package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"
)

type object = map[string]any

// A variable so that the checks can build a newer one.
var version = "0.9.0"

const (
	// Raised when the messages between the companion and the extension change incompatibly.
	wire     = 1
	hostName = "ca.beckettclarke.tuffagent"
	storeID  = "nknnbegpmeogngiojobpmempjmjdbien"
	geckoID  = "tuffagent@beckettclarke.ca"
	// The longest message passed on, either way. Chrome takes 1 MB at most from a native host.
	maxMessage = 900_000
)

// Something to tell the person or agent who asked, in words they can act on.
type problem struct{ message, code string }

func (p *problem) Error() string { return p.message }

func fail(format string, a ...any) error {
	return &problem{message: fmt.Sprintf(format, a...), code: "failed"}
}
func failAs(code, format string, a ...any) error {
	return &problem{message: fmt.Sprintf(format, a...), code: code}
}
func codeOf(err error) string {
	var p *problem
	if errors.As(err, &p) {
		return p.code
	}
	return "failed"
}

// JSON in one line.
func encode(v any) ([]byte, error) { return encodeWith(v, "") }

func encodeWith(v any, indent string) ([]byte, error) {
	var out bytes.Buffer
	e := json.NewEncoder(&out)
	e.SetEscapeHTML(false)
	e.SetIndent("", indent)
	if err := e.Encode(v); err != nil {
		return nil, err
	}
	return bytes.TrimSuffix(out.Bytes(), []byte("\n")), nil
}
func pretty(v any) string {
	out, err := encodeWith(v, "  ")
	if err != nil {
		return "{}"
	}
	return string(out)
}

// nil when it isn't a JSON object.
func decode(data []byte) object {
	var out object
	if json.Unmarshal(data, &out) != nil {
		return nil
	}
	return out
}

func text(o object, key string) string { s, _ := o[key].(string); return s }

// Everything the companion keeps. TUFFAGENT_HOME moves it (the checks use that).
func home() string {
	if set := os.Getenv("TUFFAGENT_HOME"); filepath.IsAbs(set) {
		return filepath.Clean(set)
	}
	return defaultHome()
}
func socketsPath() string { return filepath.Join(home(), "run") }
func tokensPath() string  { return filepath.Join(home(), "tokens.json") }
func programPath() string { return filepath.Join(home(), "bin", programName) }

func userHome() string { h, _ := os.UserHomeDir(); return h }

func exists(path string) bool { _, err := os.Stat(path); return err == nil }

// The tokens this computer's agents were given when the user allowed them, one per agent and browser.
var tokensTurn sync.Mutex

func tokenKey(name, browser string) string { return name + "@" + browser }

func readTokens() map[string]string {
	out := map[string]string{}
	if data, err := os.ReadFile(tokensPath()); err == nil {
		_ = json.Unmarshal(data, &out)
	}
	if out == nil {
		out = map[string]string{}
	}
	return out
}
func getToken(name, browser string) string {
	tokensTurn.Lock()
	defer tokensTurn.Unlock()
	return readTokens()[tokenKey(name, browser)]
}
func setToken(token, name, browser string) error {
	tokensTurn.Lock()
	defer tokensTurn.Unlock()
	if err := makePrivate(home()); err != nil {
		return err
	}
	// Two agents' processes may write at once: one at a time, by a lock on a file beside it.
	if guard, err := os.OpenFile(filepath.Join(home(), "tokens.lock"), os.O_CREATE|os.O_RDWR, 0o600); err == nil {
		defer guard.Close()
		_ = lockFile(guard)
	}
	all := readTokens()
	all[tokenKey(name, browser)] = token
	data, err := encode(all)
	if err != nil {
		return err
	}
	if err := writeWhole(tokensPath(), data, 0o600); err != nil {
		return fail("Couldn’t save the pairing in %s: %v", tokensPath(), err)
	}
	return nil
}

// Written under another name with its permissions already set, then moved into place, so it is
// never half there and never readable by others.
func writeWhole(path string, data []byte, mode os.FileMode) error {
	fresh := fmt.Sprintf("%s.%d.new", path, os.Getpid())
	_ = os.Remove(fresh)
	f, err := os.OpenFile(fresh, os.O_CREATE|os.O_EXCL|os.O_WRONLY, mode)
	if err != nil {
		return err
	}
	_, err = f.Write(data)
	if e := f.Close(); err == nil {
		err = e
	}
	if err == nil {
		err = os.Rename(fresh, path)
	}
	if err != nil {
		_ = os.Remove(fresh)
	}
	return err
}
