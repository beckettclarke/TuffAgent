package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

// The native messaging host. The browser starts it when the companion is switched on in
// TuffAgent's settings and ends it by closing its input. It passes messages between the
// extension and the agents connected to its socket, and decides nothing there: who may ask,
// and what they get, is the extension's business. It also asks 1Password and Bitwarden for logins,
// for the extension alone (onepassword.go, bitwarden.go), and runs the MCP servers the user added
// (servers.go).
//
// To the extension: { hello }, { c, m } (a message from connection c), { c, closed }, { op },
// { beat }, with replaced once there is a newer program in this one's place. From it: { c, m }, { op } (a question about logins or for an MCP server, answered with the same id), { beat }.

// Whether the browser started us, going by what each one passes: Chrome and Tuff the
// extension's address, Firefox our manifest's path and the extension's id.
func startedByBrowser(arguments []string) bool {
	for i, a := range arguments {
		if i > 0 && (strings.HasPrefix(a, "chrome-extension://") || a == geckoID) {
			return true
		}
	}
	return false
}

const (
	// How often the extension hears from us. Tuff puts an extension's background script to sleep
	// after half a minute without an event, which ends the connection without telling either side.
	beatEvery = 10 * time.Second
	// Beats without an answer after which nobody is there.
	missedBeats = 4
	maxClients  = 64
	// The most a browser takes from a native host in one message.
	maxFrame = 1 << 20
	// Messages waiting for one agent before it is taken to be gone.
	maxQueued = 256
)

// What goes to the extension in place of a message over the limit.
func tooLong(message object) object {
	if op, ok := message["op"].(object); ok {
		return object{"op": object{"id": op["id"], "error": object{"code": "failed", "message": "The answer is too long to pass on."}}}
	}
	return object{"c": message["c"], "closed": true}
}

func runHost(input io.Reader, output io.Writer, beat time.Duration) error {
	for _, folder := range []string{home(), socketsPath()} {
		if err := makePrivate(folder); err != nil {
			return err
		}
	}
	clearAside()
	path := filepath.Join(socketsPath(), fmt.Sprintf("%d.sock", os.Getpid()))
	door, err := listenAt(path)
	if err != nil {
		return err
	}
	defer os.Remove(path)
	defer door.Close()

	var writing sync.Mutex
	// False when the browser is gone. A message too big for it would end the connection for
	// everyone, so it is swapped for one that says so to whoever is waiting for it.
	tell := func(message object) bool {
		data, err := encode(message)
		if err == nil && len(data) > maxFrame {
			data, err = encode(tooLong(message))
		}
		if err != nil {
			return true
		}
		writing.Lock()
		defer writing.Unlock()
		_, err = output.Write(packFrame(data))
		return err == nil
	}
	can := []string{"1password", "accounts", "vaults", "mcp", "bitwarden", "checkout"}
	if raycastKind != "" {
		can = append(can, "raycast")
	}
	// Left out when the last try failed, so that the panel offers the command instead.
	if updatesItself() && readUpdateState().Error == "" {
		can = append(can, "update")
	}
	if !tell(object{"hello": object{"version": version, "wire": wire, "can": can, "onepassword": onePasswordHere()}}) {
		return nil
	}

	// Everything arrives here, and is dealt with one thing at a time.
	type arrival struct {
		id   int
		data []byte
	}
	frames, joined, said := make(chan []byte), make(chan net.Conn), make(chan arrival)
	over := make(chan struct{})
	defer close(over)
	go func() {
		defer close(frames)
		in := bufio.NewReader(input)
		for {
			frame, err := readFrame(in)
			if err != nil {
				return
			}
			select {
			case frames <- frame:
			case <-over:
				return
			}
		}
	}()
	go func() {
		for {
			c, err := door.Accept()
			if err != nil {
				select {
				case <-over:
					return
				case <-time.After(100 * time.Millisecond):
					continue
				}
			}
			select {
			case joined <- c:
			case <-over:
				c.Close()
				return
			}
		}
	}()

	// Each has a queue and a writer of its own, so that one that stops reading holds up nobody.
	type client struct {
		net.Conn
		queue chan []byte
	}
	clients, next := map[int]*client{}, 1
	var writers sync.WaitGroup
	defer func() {
		// What was said last still gets out.
		done := make(chan struct{})
		for _, c := range clients {
			close(c.queue)
		}
		go func() { writers.Wait(); close(done) }()
		select {
		case <-done:
		case <-time.After(time.Second):
		}
		for _, c := range clients {
			c.Close()
		}
	}()
	drop := func(id int) {
		if c := clients[id]; c != nil {
			delete(clients, id)
			close(c.queue)
			c.Close()
			tell(object{"c": id, "closed": true})
		}
	}
	// 1Password answers only once the user has said yes, so its questions wait apart from the rest.
	var logins logins
	go logins.stay(over, 30*time.Second, touchAfter)
	// So does Bitwarden, and neither waits for the other.
	bitwarden := newBitwarden()
	// So do the MCP servers on this computer. They end with us.
	var local servers
	defer local.close("", "", true)

	// Replaced while it runs, this is still the old one until the extension starts it again, which
	// it does when nothing is going on.
	began, _ := os.Stat(programPath())
	// Windows only looks up which file it is when that is first asked, which must not be after an update.
	_ = os.SameFile(began, began)
	go keepUpdated(over)
	replaced := func() bool {
		now, err := os.Stat(programPath())
		return began != nil && err == nil && !os.SameFile(began, now)
	}
	// Only an extension that answers beats is held to it.
	unanswered, answers := 0, false
	ticks := time.NewTicker(beat)
	defer ticks.Stop()
	for {
		select {
		case <-ticks.C:
			if answers && unanswered >= missedBeats {
				return nil
			}
			message := object{"beat": 1}
			if replaced() {
				message["replaced"] = true
			}
			if !tell(message) {
				return nil
			}
			unanswered++

		case frame, open := <-frames:
			// The browser closed our input: it quit, or the switch went off.
			if !open {
				return nil
			}
			unanswered = 0
			var m struct {
				Beat any             `json:"beat"`
				Op   object          `json:"op"`
				C    int             `json:"c"`
				M    json.RawMessage `json:"m"`
			}
			if json.Unmarshal(frame, &m) != nil {
				continue
			}
			if m.Beat != nil {
				answers = true
			} else if m.Op != nil {
				go func() {
					var reply object
					switch kind, _, _ := strings.Cut(text(m.Op, "method"), "."); kind {
					case "mcp":
						reply = local.answer(m.Op)
					case "bw":
						reply = bitwarden.answer(m.Op)
					case "raycast":
						reply = answerRaycast(m.Op)
					case "update":
						reply = object{"result": object{}}
						if updatesItself() {
							_, _, _ = updateAndSay(context.Background(), false)
						}
					default:
						reply = logins.answer(m.Op)
					}
					reply["id"] = m.Op["id"]
					for _, part := range inParts(reply) {
						tell(object{"op": part})
					}
				}()
			} else if c := clients[m.C]; c != nil && m.M != nil {
				var line bytes.Buffer
				if json.Compact(&line, m.M) == nil {
					select {
					case c.queue <- line.Bytes():
					default: // hasn't read for that long: it is gone
						drop(m.C)
					}
				}
			}

		case c := <-joined:
			if len(clients) >= maxClients || !sameUser(c) {
				c.Close()
				continue
			}
			id := next
			next++
			mine := &client{c, make(chan []byte, maxQueued)}
			clients[id] = mine
			writers.Add(1)
			go func() {
				defer writers.Done()
				for line := range mine.queue {
					// Closed, it is dropped by its reader below.
					if sendLine(c, line) != nil {
						c.Close()
						return
					}
				}
			}()
			go func() {
				in := bufio.NewReader(c)
				for {
					line, err := readLine(in)
					// Only a JSON object is passed on; anything else ends the connection.
					if err == nil && (!utf8.Valid(line) || decode(line) == nil) {
						err = io.ErrUnexpectedEOF
					}
					if err != nil {
						line = nil
					}
					select {
					case said <- arrival{id, line}:
					case <-over:
						return
					}
					if err != nil {
						return
					}
				}
			}()

		case a := <-said:
			if clients[a.id] == nil {
				continue
			}
			if a.data == nil || len(a.data) > maxFrame-100 {
				drop(a.id)
			} else if !tell(object{"c": a.id, "m": json.RawMessage(a.data)}) {
				return nil
			}
		}
	}
}

// A server's answer can hold a picture, which is more than a browser takes at once: the text of
// it goes in parts, the last one with the rest of the reply.
func inParts(reply object) []object {
	const most = maxFrame / 4 // JSON text can double when it is put in JSON
	result, _ := reply["result"].(object)
	message, _ := result["message"].(string)
	var out []object
	for len(message) > most {
		n := most
		for n > 0 && !utf8.RuneStart(message[n]) {
			n--
		}
		out = append(out, object{"id": reply["id"], "part": message[:n]})
		message = message[n:]
	}
	if len(out) > 0 {
		result["message"] = message
	}
	return append(out, reply)
}
