package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"io"
	"maps"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
)

// MCP servers that are programs on this computer, started for TuffAgent and spoken to over
// their input and output. The user adds each one here, in a terminal (`tuffagent server add`).
// The extension only names the one it wants: it can't say what to run, nor see the command.

// One server as it is kept. Path is the PATH of the terminal it was added in: a browser
// starts programs with a shorter one, in which npx, uvx and the like aren't found.
type localServer struct {
	Command []string          `json:"command"`
	Env     map[string]string `json:"env,omitempty"`
	Folder  string            `json:"folder,omitempty"`
	Path    string            `json:"path,omitempty"`
}

var serverName = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9 _.-]{0,39}$`)

func serversPath() string { return filepath.Join(home(), "servers.json") }

func readServers() (map[string]localServer, error) {
	out := map[string]localServer{}
	data, err := os.ReadFile(serversPath())
	if os.IsNotExist(err) {
		return out, nil
	}
	if err != nil || json.Unmarshal(data, &out) != nil || out == nil {
		return nil, fail("Couldn’t read %s.", serversPath())
	}
	return out, nil
}

// Readable by this user alone: what is passed to a server can hold keys.
func writeServers(all map[string]localServer) error {
	if err := makePrivate(home()); err != nil {
		return err
	}
	return writeWhole(serversPath(), []byte(pretty(all)), 0o600)
}

func addServer(name string, command, env []string, folder string) error {
	if !serverName.MatchString(name) {
		return fail("Give it a short name of letters and numbers.")
	}
	if len(command) == 0 {
		return fail("Say how to start it, after --. For example: tuffagent server add files -- npx -y @modelcontextprotocol/server-filesystem ~/Documents")
	}
	program, err := exec.LookPath(command[0])
	if err == nil {
		program, err = filepath.Abs(program)
	}
	if err != nil {
		return fail("There is no program %s here.", command[0])
	}
	s := localServer{Command: append([]string{program}, command[1:]...), Path: os.Getenv("PATH")}
	for _, one := range env {
		key, value, ok := strings.Cut(one, "=")
		if !ok || key == "" {
			return fail("--env takes NAME=VALUE.")
		}
		if s.Env == nil {
			s.Env = map[string]string{}
		}
		s.Env[key] = value
	}
	if folder != "" {
		if s.Folder, err = filepath.Abs(folder); err != nil || !exists(s.Folder) {
			return fail("There is no folder %s.", folder)
		}
	}
	all, err := readServers()
	if err != nil {
		return err
	}
	for other := range all {
		if other != name && strings.EqualFold(other, name) {
			return fail("There is already a server called %s.", other)
		}
	}
	all[name] = s
	return writeServers(all)
}

func removeServer(name string) error {
	all, err := readServers()
	if err != nil {
		return err
	}
	if _, ok := all[name]; !ok {
		return fail("There is no server called %s. See tuffagent server list.", name)
	}
	delete(all, name)
	return writeServers(all)
}

func serverNames() ([]string, error) {
	all, err := readServers()
	return slices.Sorted(maps.Keys(all)), err
}

// ── Running ones ──

const (
	// A first start can download the server.
	longestAnswer = 5 * time.Minute
	maxServers    = 32
	// A page's screenshot or a file, inside the one message a browser takes.
	maxAnswer = 32 << 20
)

type runningServer struct {
	cmd     *exec.Cmd
	in      io.WriteCloser
	writing sync.Mutex
	turn    sync.Mutex
	waiting map[string]chan json.RawMessage
	over    chan struct{}
	last    *tail
}

// The end of what a server says on its error output, to say why it stopped.
type tail struct {
	sync.Mutex
	text []byte
}

func (t *tail) Write(p []byte) (int, error) {
	t.Lock()
	defer t.Unlock()
	t.text = append(t.text, p...)
	if n := len(t.text) - 600; n > 0 {
		t.text = slices.Clone(t.text[n:])
	}
	return len(p), nil
}
func (t *tail) String() string {
	t.Lock()
	defer t.Unlock()
	return strings.TrimSpace(strings.ToValidUTF8(string(t.text), ""))
}

func startServer(s localServer) (*runningServer, error) {
	if len(s.Command) == 0 {
		return nil, fail("It has no command. Add it again.")
	}
	cmd := exec.Command(s.Command[0], s.Command[1:]...)
	cmd.Dir = s.Folder
	if cmd.Dir == "" {
		cmd.Dir = userHome()
	}
	cmd.Env = os.Environ()
	if s.Path != "" {
		cmd.Env = append(cmd.Env, "PATH="+s.Path)
	}
	for k, v := range s.Env {
		cmd.Env = append(cmd.Env, k+"="+v)
	}
	asGroup(cmd)
	r := &runningServer{cmd: cmd, waiting: map[string]chan json.RawMessage{}, over: make(chan struct{}), last: &tail{}}
	cmd.Stderr = r.last
	// A program it left behind may hold these open; it isn't waited for.
	cmd.WaitDelay = time.Second
	in, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	r.in = in
	if err := cmd.Start(); err != nil {
		return nil, fail("Couldn’t start it: %v", err)
	}
	go r.listen(out)
	return r, nil
}

func (r *runningServer) listen(out io.Reader) {
	lines := bufio.NewReader(out)
	for {
		line, err := longLine(lines)
		if err != nil {
			break
		}
		var m struct {
			ID     json.RawMessage `json:"id"`
			Method string          `json:"method"`
		}
		// Programs print other things too; only messages count.
		if json.Unmarshal(line, &m) != nil || len(m.ID) == 0 || string(m.ID) == "null" {
			continue
		}
		if m.Method != "" {
			// It asks something of us. We offer nothing but to say we are here.
			reply := object{"jsonrpc": "2.0", "id": m.ID, "error": object{"code": -32601, "message": "Not offered"}}
			if m.Method == "ping" {
				reply = object{"jsonrpc": "2.0", "id": m.ID, "result": object{}}
			}
			if data, err := encode(reply); err == nil {
				go r.write(data)
			}
			continue
		}
		r.turn.Lock()
		to := r.waiting[string(m.ID)]
		delete(r.waiting, string(m.ID))
		r.turn.Unlock()
		if to != nil {
			to <- slices.Clone(line)
		}
	}
	r.stop()
	_ = r.cmd.Wait()
	close(r.over)
}

func longLine(r *bufio.Reader) ([]byte, error) {
	var line []byte
	for {
		part, err := r.ReadSlice('\n')
		line = append(line, part...)
		if len(line) > maxAnswer {
			return nil, io.ErrShortBuffer
		}
		if err == bufio.ErrBufferFull {
			continue
		}
		if err != nil {
			return nil, err
		}
		return bytes.TrimSpace(line), nil
	}
}

func (r *runningServer) write(line []byte) error {
	r.writing.Lock()
	defer r.writing.Unlock()
	_, err := r.in.Write(append(slices.Clone(line), '\n'))
	return err
}

// Asked to go by closing its input, and made to if it doesn't.
func (r *runningServer) stop() {
	_ = r.in.Close()
	go func() {
		select {
		case <-r.over:
		case <-time.After(2 * time.Second):
			endGroup(r.cmd)
		}
	}()
}

func (r *runningServer) ended() error {
	if said := r.last.String(); said != "" {
		return failAs("ended", "It stopped. The last it said: %s", said)
	}
	return failAs("ended", "It stopped without saying why.")
}

// Sends one message, and waits for the answer if it is a question.
func (r *runningServer) ask(message []byte, patience time.Duration) (json.RawMessage, error) {
	var m struct {
		ID json.RawMessage `json:"id"`
	}
	if json.Unmarshal(message, &m) != nil {
		return nil, fail("That isn’t a message.")
	}
	question := len(m.ID) > 0 && string(m.ID) != "null"
	to := make(chan json.RawMessage, 1)
	if question {
		r.turn.Lock()
		r.waiting[string(m.ID)] = to
		r.turn.Unlock()
		defer func() { r.turn.Lock(); delete(r.waiting, string(m.ID)); r.turn.Unlock() }()
	}
	// One that doesn't read its input holds up this question, not the companion.
	wrote := make(chan error, 1)
	go func() { wrote <- r.write(message) }()
	late := time.NewTimer(patience)
	defer late.Stop()
	for {
		select {
		case err := <-wrote:
			wrote = nil
			if err != nil {
				select {
				case <-r.over:
				case <-time.After(3 * time.Second):
				}
				return nil, r.ended()
			}
			if !question {
				return nil, nil
			}
		case answer := <-to:
			return answer, nil
		case <-r.over:
			// Its last words may have come just before.
			select {
			case answer := <-to:
				return answer, nil
			default:
				return nil, r.ended()
			}
		case <-late.C:
			return nil, failAs("timeout", "It didn’t answer in time.")
		}
	}
}

// The servers in use. Each client of each page has one of its own: `session` is the page, `client` its client.
type servers struct {
	turn   sync.Mutex
	open   map[string]*runningServer
	closed bool
}

// Only a client saying hello starts one. Anything else sent to one that isn't running is told so,
// before it is sent: a new one wouldn't know what was said to the last.
func (s *servers) get(session, client, name string, hello bool) (*runningServer, error) {
	s.turn.Lock()
	defer s.turn.Unlock()
	if s.closed {
		return nil, fail("The companion is closing.")
	}
	key := session + "\n" + client + "\n" + name
	if r := s.open[key]; r != nil {
		select {
		case <-r.over:
			delete(s.open, key)
		default:
			return r, nil
		}
	}
	if !hello {
		return nil, failAs("gone", "The server isn’t running any more.")
	}
	all, err := readServers()
	if err != nil {
		return nil, err
	}
	one, ok := all[name]
	if !ok {
		return nil, failAs("unknown", "The companion has no server called %s. See tuffagent server list.", name)
	}
	if len(s.open) >= maxServers {
		return nil, fail("Too many servers are running.")
	}
	r, err := startServer(one)
	if err != nil {
		return nil, err
	}
	if s.open == nil {
		s.open = map[string]*runningServer{}
	}
	s.open[key] = r
	return r, nil
}

// Stops one client's servers, one page's (no client), or everyone's.
func (s *servers) close(session, client string, everyone bool) {
	of := session + "\n"
	if client != "" {
		of += client + "\n"
	}
	s.turn.Lock()
	var stopped []*runningServer
	for key, r := range s.open {
		if everyone || strings.HasPrefix(key, of) {
			delete(s.open, key)
			r.stop()
			stopped = append(stopped, r)
		}
	}
	s.closed = s.closed || everyone
	s.turn.Unlock()
	if everyone {
		// The companion ends next, so there is no later to make them go in.
		patience := time.After(time.Second)
		for _, r := range stopped {
			select {
			case <-r.over:
			case <-patience:
				for _, x := range stopped {
					endGroup(x.cmd)
				}
				return
			}
		}
	}
}

// { method: "mcp.list" }, { method: "mcp.send", session, client, server, message } or
// { method: "mcp.close", session, client }.
// A message is JSON as text, so nothing in it is changed on the way.
func (s *servers) answer(m object) object {
	result, err := s.do(m)
	if err != nil {
		return object{"error": object{"code": codeOf(err), "message": err.Error()}}
	}
	return object{"result": result}
}

func (s *servers) do(m object) (object, error) {
	session := text(m, "session")
	switch text(m, "method") {
	case "mcp.list":
		names, err := serverNames()
		if names == nil {
			names = []string{}
		}
		program, _ := os.Executable()
		return object{"servers": names, "program": program}, err
	case "mcp.close":
		s.close(session, text(m, "client"), false)
		return object{}, nil
	case "mcp.send":
		message := []byte(text(m, "message"))
		what := decode(message)
		if session == "" || what == nil {
			return nil, fail("That isn’t a message.")
		}
		r, err := s.get(session, text(m, "client"), text(m, "server"), text(what, "method") == "initialize")
		if err != nil {
			return nil, err
		}
		var line bytes.Buffer
		if json.Compact(&line, message) != nil {
			return nil, fail("That isn’t a message.")
		}
		answer, err := r.ask(line.Bytes(), longestAnswer)
		if err != nil {
			return nil, err
		}
		return object{"message": string(answer)}, nil
	}
	return nil, fail("The companion doesn’t know that. Update it.")
}
