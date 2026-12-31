package main

import (
	"bufio"
	"context"
	"errors"
	"net"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"
)

// A browser with the companion switched on, as an agent's side reaches it.
type browser struct {
	socket, name, version string
	// This copy of the extension's own id for itself: pairings are kept by it.
	instance string
}

// Every browser connected now, the latest first. Sockets left by a crash are cleared away.
func connectedBrowsers() []browser {
	entries, _ := os.ReadDir(socketsPath())
	made := map[string]time.Time{}
	var paths []string
	for _, e := range entries {
		if info, err := e.Info(); err == nil && filepath.Ext(e.Name()) == ".sock" {
			path := filepath.Join(socketsPath(), e.Name())
			paths = append(paths, path)
			made[path] = info.ModTime()
		}
	}
	sort.SliceStable(paths, func(i, j int) bool { return made[paths[i]].After(made[paths[j]]) })
	var out []browser
	for _, path := range paths {
		c, err := dial(path)
		if err != nil {
			if errors.Is(err, connectionRefused) {
				_ = os.Remove(path)
			}
			continue
		}
		reply, err := call(context.Background(), c, "info", object{}, "", "", 5*time.Second)
		c.Close()
		if err != nil || reply == nil {
			continue
		}
		b := browser{path, text(reply, "browser"), text(reply, "version"), text(reply, "instance")}
		if b.name == "" {
			b.name = "Browser"
		}
		out = append(out, b)
	}
	return out
}

const noBrowser = "No browser is connected. Open the browser TuffAgent is in, and turn on the companion with the Companion button at the top of TuffAgent."

// The one to use: `wanted` by name where given, else the one connected last.
func pickBrowser(wanted string) (browser, error) {
	all := connectedBrowsers()
	if len(all) == 0 {
		return browser{}, failAs("offline", noBrowser)
	}
	if wanted == "" {
		return all[0], nil
	}
	var names []string
	for _, b := range all {
		if strings.Contains(strings.ToLower(b.name), strings.ToLower(wanted)) {
			return b, nil
		}
		names = append(names, b.name)
	}
	return browser{}, failAs("offline", "%s isn’t connected. Connected now: %s.", wanted, strings.Join(names, ", "))
}

var errCancelled = failAs("cancelled", "Called off.")

// One question and its answer. A connection takes one at a time.
func call(ctx context.Context, c net.Conn, method string, params object, name, token string, timeout time.Duration) (object, error) {
	message := object{"id": 1, "method": method, "params": params, "name": name}
	if token != "" {
		message["token"] = token
	}
	line, err := encode(message)
	if err != nil {
		return nil, err
	}
	if len(line) >= maxMessage {
		return nil, fail("That message is too long.")
	}
	gone := failAs("offline", "The browser went away.")
	// Called off, the connection goes, which tells the browser nobody waits any more.
	defer context.AfterFunc(ctx, func() { c.Close() })()
	if sendLine(c, line) != nil {
		return nil, gone
	}
	_ = c.SetReadDeadline(time.Now().Add(timeout))
	in := bufio.NewReader(c)
	for {
		line, err := readLine(in)
		if errors.Is(err, os.ErrDeadlineExceeded) {
			return nil, failAs("timeout", "The browser didn’t answer in time.")
		}
		if ctx.Err() != nil {
			return nil, errCancelled
		}
		if err != nil {
			return nil, gone
		}
		reply := decode(line)
		if reply == nil || reply["id"] != 1.0 {
			continue
		}
		if e, ok := reply["error"].(object); ok {
			p := &problem{text(e, "message"), text(e, "code")}
			if p.message == "" {
				p.message = "It didn’t work."
			}
			if p.code == "" {
				p.code = "failed"
			}
			return nil, p
		}
		result, _ := reply["result"].(object)
		return result, nil
	}
}

// An agent talking to a browser: pairs the first time it is needed.
type agent struct {
	name, wanted string
	// Told when the user has something to do in the browser before the call can go on.
	onPairing func(browser)
	pairing   sync.Mutex
	// Pairing asks for everything at once.
	setup bool
}

func newAgent(name, wanted string) *agent {
	clean := []rune(strings.TrimSpace(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return -1
		}
		return r
	}, name)))
	if len(clean) > 60 {
		clean = clean[:60]
	}
	if len(clean) == 0 {
		clean = []rune("Unnamed agent")
	}
	if wanted == "" {
		wanted = os.Getenv("TUFFAGENT_BROWSER")
	}
	return &agent{name: string(clean), wanted: wanted}
}

const usualTimeout = 30 * time.Second

func (a *agent) call(ctx context.Context, method string, params object, timeout time.Duration) (object, error) {
	b, err := pickBrowser(a.wanted)
	if err != nil {
		return nil, err
	}
	token := getToken(a.name, b.instance)
	if token == "" {
		if token, err = a.pair(ctx, b, ""); err != nil {
			return nil, err
		}
	}
	if ctx.Err() != nil {
		return nil, errCancelled
	}
	out, err := a.ask(ctx, b, method, params, token, timeout)
	if err != nil && codeOf(err) == "unpaired" {
		// The user removed it in Settings, or the extension was installed afresh.
		if token, err = a.pair(ctx, b, token); err != nil {
			return nil, err
		}
		return a.ask(ctx, b, method, params, token, timeout)
	}
	return out, err
}

func (a *agent) ask(ctx context.Context, b browser, method string, params object, token string, timeout time.Duration) (object, error) {
	c, err := dial(b.socket)
	if err != nil {
		return nil, failAs("offline", "The browser went away.")
	}
	defer c.Close()
	out, err := call(ctx, c, method, params, a.name, token, timeout)
	if out == nil {
		out = object{}
	}
	return out, err
}

// Asks the user, in the browser. Calls made meanwhile wait for the same answer.
func (a *agent) pair(ctx context.Context, b browser, old string) (string, error) {
	a.pairing.Lock()
	defer a.pairing.Unlock()
	if now := getToken(a.name, b.instance); now != "" && now != old {
		return now, nil
	}
	if a.onPairing != nil {
		a.onPairing(b)
	}
	reply, err := a.ask(ctx, b, "pair", object{"setup": a.setup}, "", 150*time.Second)
	if err != nil {
		return "", err
	}
	token := text(reply, "token")
	if token == "" {
		return "", fail("Pairing didn’t work.")
	}
	return token, setToken(token, a.name, b.instance)
}
