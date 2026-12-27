package main

import (
	"context"
	"encoding/json"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
)

// Reads logins from Bitwarden, for the extension's sign_in tool, through `bw`, Bitwarden's own
// command-line tool, which the user installs and logs in to. Unlocking gives a session key, which
// is kept here in memory and nowhere else: it goes when the companion ends, when the user locks
// it, or after an hour unused. The Bitwarden app unlocks it with a fingerprint where it is set up
// to; else the user types the master password in the extension, which goes to `bw` and is dropped.
//
// What a login may be used for is decided twice: by Bitwarden, with the user's own rules for
// matching websites, and by the rule 1Password's logins are held to (matches in onepassword.go).
type bitwarden struct {
	turn    sync.Mutex
	session string
	offered map[string]bool
	idle    *time.Timer
	// Runs `bw` with these words and variables, and gives what it wrote. The checks put their own here.
	run func(patience time.Duration, variables, words []string) ([]byte, error)
}

const (
	bitwardenIdle = time.Hour
	// Most answers take well under a second.
	bitwardenPatience = 30 * time.Second
	// The user may be looking for their fingerprint reader.
	fingerprintPatience = time.Minute
	// The variable the master password is passed in: never as a word, which other users can see.
	passwordVariable = "TUFFAGENT_BITWARDEN_PASSWORD"
)

var bitwardenID = regexp.MustCompile(`^[0-9A-Fa-f-]{36}$`)

func newBitwarden() *bitwarden {
	return &bitwarden{offered: map[string]bool{}, run: runBitwarden}
}

// The extension's questions about it: { id, method: "bw.…", … }. As with 1Password, they come
// over the browser's own pipe, and agents on the socket have no way to ask them.
func (b *bitwarden) answer(m object) object {
	b.turn.Lock()
	defer b.turn.Unlock()
	result, err := b.do(m)
	if err != nil {
		return object{"error": object{"code": codeOf(err), "message": err.Error()}}
	}
	return object{"result": result}
}

func (b *bitwarden) do(m object) (object, error) {
	urls := stringsIn(m["urls"])
	switch text(m, "method") {
	case "bw.status":
		return b.status()
	case "bw.unlock":
		if err := b.unlock(text(m, "password")); err != nil {
			return nil, err
		}
		return b.status()
	case "bw.lock":
		b.lock()
		return object{}, nil
	case "bw.find":
		return b.find(urls)
	case "bw.get":
		return b.get(text(m, "login"), urls, stringsIn(m["want"]))
	}
	return nil, fail("The companion doesn’t know that. Update it.")
}

// ── What the extension asks ──

// { state: missing, out, locked or unlocked, email }.
func (b *bitwarden) status() (object, error) {
	data, err := b.ask(bitwardenPatience, nil, "status")
	if err != nil && codeOf(err) == "missing" {
		return object{"state": "missing"}, nil
	}
	if err != nil {
		return nil, err
	}
	template, _ := decode(data)["template"].(object)
	state := map[string]string{"unauthenticated": "out", "locked": "locked", "unlocked": "unlocked"}[text(template, "status")]
	if state == "" {
		return nil, errOddBitwarden
	}
	return object{"state": state, "email": text(template, "userEmail")}, nil
}

// With no password, through the Bitwarden app.
func (b *bitwarden) unlock(password string) error {
	b.session = ""
	var data []byte
	var err error
	if password == "" {
		if data, err = b.ask(fingerprintPatience, nil, "unlock"); err != nil && codeOf(err) == "silent" {
			// It wanted to ask for the password, and there was nobody to ask.
			return errLocked
		}
	} else {
		data, err = b.ask(bitwardenPatience, []string{passwordVariable + "=" + password}, "unlock", "--passwordenv", passwordVariable)
		if err != nil && codeOf(err) == "failed" {
			return failAs("wrong", "That didn’t unlock Bitwarden. Check the master password.")
		}
	}
	if err != nil {
		return err
	}
	key := text(decode(data), "raw")
	if key == "" {
		return errOddBitwarden
	}
	b.session = key
	b.used()
	// It keeps a copy of the vault. Offline, that is still good to use.
	_, _ = b.ask(10*time.Second, nil, "sync")
	return nil
}

func (b *bitwarden) lock() {
	b.session, b.offered = "", map[string]bool{}
	if b.idle != nil {
		b.idle.Stop()
		b.idle = nil
	}
}

func (b *bitwarden) used() {
	if b.idle != nil {
		b.idle.Stop()
	}
	var mine *time.Timer
	mine = time.AfterFunc(bitwardenIdle, func() {
		b.turn.Lock()
		defer b.turn.Unlock()
		// Used again while this waited for its turn.
		if b.idle == mine {
			b.lock()
		}
	})
	b.idle = mine
}

// The logins saved for the page: `urls` is its address and, for a form in a frame, the frame's too.
func (b *bitwarden) find(urls []string) (object, error) {
	if !safePages(urls) {
		return nil, fail("Logins are only filled in on https pages.")
	}
	var fitting []bitwardenItem
	for i, u := range slices.Compact(slices.Clone(urls)) {
		var some []bitwardenItem
		if err := b.unlocked(&some, "list", "items", "--url", bareAddress(u)); err != nil {
			return nil, err
		}
		if i == 0 {
			fitting = some
			continue
		}
		// Bitwarden has to give it for the frame and for each page around it.
		fitting = slices.DeleteFunc(fitting, func(a bitwardenItem) bool {
			return !slices.ContainsFunc(some, func(x bitwardenItem) bool { return x.ID == a.ID })
		})
	}
	fitting = slices.DeleteFunc(fitting, func(x bitwardenItem) bool { return !bitwardenID.MatchString(x.ID) || !x.usable(urls) })
	fits := len(fitting)
	fitting = slices.DeleteFunc(fitting, func(x bitwardenItem) bool { return x.Reprompt != 0 })
	if len(fitting) == 0 && fits > 0 {
		return nil, failAs("reprompt", "The Bitwarden login for this page is set to ask for the master password each time, so only the user can fill it in.")
	}
	slices.SortStableFunc(fitting, func(a, c bitwardenItem) int { return a.login().distance(urls) - c.login().distance(urls) })
	found := []object{}
	for _, x := range fitting[:min(len(fitting), maxLogins)] {
		b.offered[x.ID] = true
		found = append(found, object{"id": x.ID, "title": x.login().title, "username": x.Login.Username})
	}
	return object{"logins": found}, nil
}

// The values asked for (`username`, `password`, `code`), as many as the item has.
func (b *bitwarden) get(id string, urls, want []string) (object, error) {
	if !b.offered[id] {
		return nil, fail("That login wasn’t offered for this page.")
	}
	var x bitwardenItem
	if err := b.unlocked(&x, "get", "item", id); err != nil {
		return nil, err
	}
	if x.ID != id || x.Reprompt != 0 || !safePages(urls) || !x.usable(urls) {
		return nil, failAs("elsewhere", "That login isn’t saved for this address.")
	}
	out := object{}
	if slices.Contains(want, "username") && x.Login.Username != "" {
		out["username"] = x.Login.Username
	}
	if slices.Contains(want, "password") && x.Login.Password != "" {
		out["password"] = x.Login.Password
	}
	if slices.Contains(want, "code") && x.Login.Totp != "" {
		// Codes are a paid feature: without it there is just no code.
		var code struct{ Data string }
		if err := b.unlocked(&code, "get", "totp", id); err == nil && code.Data != "" {
			out["code"] = code.Data
		}
	}
	return out, nil
}

// ── Items ──

type bitwardenItem struct {
	Type     int
	ID       string
	Name     string
	Reprompt int
	Deleted  *string `json:"deletedDate"`
	Login    struct {
		Username, Password, Totp string
		Uris                     []struct {
			URI   string
			Match *int
		}
	}
}

func (x bitwardenItem) usable(urls []string) bool {
	return x.Type == 1 && x.Deleted == nil && x.login().fits(urls)
}

// How Bitwarden numbers its rules for a website, as the rules `matches` knows. A pattern is the
// user's own code for telling addresses apart, which can't be held to one site: it counts for nothing.
var bitwardenRules = []string{"", "ExactDomain", "StartsWith", "Exact", "Never", "Never"}

func (x bitwardenItem) login() login {
	l := login{id: x.ID, title: x.Name}
	if l.title == "" {
		l.title = "Login"
	}
	for _, w := range x.Login.Uris {
		rule := ""
		if w.Match != nil {
			if rule = "Never"; *w.Match >= 0 && *w.Match < len(bitwardenRules) {
				rule = bitwardenRules[*w.Match]
			}
		}
		saved := w.URI
		// Bitwarden's rule for a host says nothing of http or https.
		if rest, plain := strings.CutPrefix(saved, "http://"); plain && rule == "ExactDomain" && !hasPort(saved) {
			saved = "https://" + rest
		}
		l.websites = append(l.websites, website{saved, rule})
	}
	return l
}

// The address without what may be private in it, as other users can see what a program was
// started with. Bitwarden only looks at the rest, unless a whole address was saved with a query.
func bareAddress(address string) string {
	u, err := url.Parse(address)
	if err != nil {
		return ""
	}
	return (&url.URL{Scheme: u.Scheme, Host: u.Host, Path: u.Path, RawPath: u.RawPath}).String()
}

// ── bw ──

var (
	errOddBitwarden = fail("Bitwarden’s command-line tool answered in a way this companion doesn’t know. Update both.")
	errLocked       = failAs("locked", "Bitwarden is locked.")
)

// Asks something that needs the vault open, opening it with the Bitwarden app if it can be.
func (b *bitwarden) unlocked(into any, words ...string) error {
	var data []byte
	err := errLocked
	if b.session != "" {
		data, err = b.ask(bitwardenPatience, nil, words...)
	}
	// Locked, or unlocked again elsewhere since, which makes the key we have worthless.
	if err != nil && codeOf(err) == "locked" {
		if err = b.unlock(""); err == nil {
			data, err = b.ask(bitwardenPatience, nil, words...)
		}
	}
	if err != nil {
		return err
	}
	b.used()
	// A list is one level further in.
	if list := (struct{ Data json.RawMessage }{}); words[0] == "list" {
		if json.Unmarshal(data, &list) != nil {
			return errOddBitwarden
		}
		data = list.Data
	}
	if json.Unmarshal(data, into) != nil {
		return errOddBitwarden
	}
	return nil
}

func (b *bitwarden) ask(patience time.Duration, variables []string, words ...string) ([]byte, error) {
	variables = append(slices.Clone(variables), "BW_RESPONSE=true")
	// It asks nothing itself, except that unlocking without a password is a question to the app.
	if len(words) != 1 || words[0] != "unlock" {
		variables = append(variables, "BW_NOINTERACTION=true")
	}
	if b.session != "" {
		variables = append(variables, "BW_SESSION="+b.session)
	}
	out, err := b.run(patience, variables, words)
	if err != nil {
		return nil, err
	}
	// The answer is one line of JSON, perhaps after other things it had to say.
	var reply struct {
		Success *bool
		Message string
		Data    json.RawMessage
	}
	for _, line := range strings.Split(string(out), "\n") {
		if line = strings.TrimSpace(line); strings.HasPrefix(line, "{") {
			_ = json.Unmarshal([]byte(line), &reply)
		}
	}
	if reply.Success == nil {
		return nil, failAs("silent", "Bitwarden’s command-line tool said nothing.")
	}
	if *reply.Success {
		return reply.Data, nil
	}
	said, _, _ := strings.Cut(strings.TrimSpace(reply.Message), "\n")
	switch low := strings.ToLower(said); {
	case strings.Contains(low, "not logged in"):
		return nil, failAs("out", "Bitwarden’s command-line tool isn’t logged in. Run bw login in a terminal.")
	case strings.Contains(low, "locked"):
		return nil, errLocked
	}
	return nil, fail("Bitwarden: %s", said)
}

// The checks' stand-in for bw, set only in a build made for them (-tags standin).
var standInBitwarden = func() []string { return nil }

func runBitwarden(patience time.Duration, variables, words []string) ([]byte, error) {
	command := standInBitwarden()
	if command == nil {
		command = findBitwarden()
	}
	if command == nil {
		return nil, failAs("missing", "Bitwarden’s command-line tool, bw, isn’t on this computer.")
	}
	ctx, cancel := context.WithTimeout(context.Background(), patience)
	defer cancel()
	cmd := exec.CommandContext(ctx, command[0], slices.Concat(command[1:], words)...)
	cmd.Dir = userHome()
	// Settings of the user's own, such as where it keeps its data, stay; a session doesn't.
	cmd.Env = slices.DeleteFunc(os.Environ(), func(v string) bool {
		return slices.ContainsFunc([]string{"BW_SESSION=", "BW_RAW=", "BW_PRETTY=", "BW_QUIET=", "BW_CLEANEXIT="}, func(k string) bool { return strings.HasPrefix(strings.ToUpper(v), k) })
	})
	// It is often a script for a Node that is beside it, which a browser's short PATH doesn't have.
	path := append([]string{filepath.Dir(command[0])}, toolFolders()...)
	cmd.Env = append(cmd.Env, "PATH="+strings.Join(append(path, os.Getenv("PATH")), string(os.PathListSeparator)))
	cmd.Env = append(cmd.Env, variables...)
	asGroup(cmd)
	cmd.Cancel = func() error { endGroup(cmd); return nil }
	cmd.WaitDelay = time.Second
	out, err := cmd.Output()
	if ctx.Err() != nil {
		return nil, failAs("timeout", "Bitwarden didn’t answer in time.")
	}
	// It ends with 1 when the answer is a no, which the answer itself says better.
	if _, ended := err.(*exec.ExitError); err != nil && !ended {
		return nil, fail("Couldn’t start Bitwarden’s command-line tool: %v", err)
	}
	return out, nil
}
