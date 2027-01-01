package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"
)

// Keeps this program up to date. While a browser has it running, it looks now and then for a newer
// one on GitHub, checks it and puts it in its own place. The extension then changes to it once no
// task is running (`replaced` in host.go). Nothing runs for this while the browser is closed.
// The rules it keeps are in docs/invariants/companion.md, 10.

// Where the newest one is described, in companion.json: TuffAgent's newest GitHub release,
// which is only made the newest once the companion in it was tried on every system. Empty, it never looks.
var updatesFrom = "https://github.com/beckettclarke/TuffAgent/releases/latest/download"

const (
	updateEvery = 6 * time.Hour
	// After one that failed, such as with no connection.
	updateRetry = 30 * time.Minute
	maxProgram  = 100 << 20
)

// companion.json, as scripts/release/build-companion.mjs writes it.
type release struct {
	Version  string            `json:"version"`
	Wire     int               `json:"wire"`
	From     string            `json:"from"`     // the address the programs are at
	Programs map[string]string `json:"programs"` // name → SHA-256
}

// How the last look went, kept for the next one and for hello.
type updateState struct {
	At    time.Time `json:"at"`
	Error string    `json:"error,omitempty"`
}

func updateStatePath() string { return filepath.Join(home(), "update.json") }
func updateLockPath() string  { return filepath.Join(home(), "update.lock") }

// Its presence is the user's no to updates by themselves.
func noUpdatesPath() string { return filepath.Join(home(), "no-updates") }

func readUpdateState() (s updateState) {
	if data, err := os.ReadFile(updateStatePath()); err == nil {
		_ = json.Unmarshal(data, &s)
	}
	return s
}

func updateDue(s updateState, now time.Time) bool {
	wait := updateEvery
	if s.Error != "" {
		wait = updateRetry
	}
	// A time still to come is from a clock that was wrong.
	return s.At.After(now) || now.Sub(s.At) >= wait
}

// Whether version a came before b. One that can't be read came before any.
func isOlder(a, b string) bool {
	x, y := strings.Split(a, "."), strings.Split(b, ".")
	for i := 0; i < max(len(x), len(y)); i++ {
		n, m := 0, 0
		if i < len(x) {
			n, _ = strconv.Atoi(x[i])
		}
		if i < len(y) {
			m, _ = strconv.Atoi(y[i])
		}
		if n != m {
			return n < m
		}
	}
	return false
}

var downloads = &http.Client{CheckRedirect: func(to *http.Request, via []*http.Request) error {
	if len(via) >= 10 {
		return errors.New("too many redirects")
	}
	if via[0].URL.Scheme == "https" && to.URL.Scheme != "https" {
		return errors.New("it was sent on to an address that isn’t https")
	}
	return nil
}}

func download(ctx context.Context, address string, most int64) ([]byte, error) {
	q, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, err
	}
	r, err := downloads.Do(q)
	if err != nil {
		return nil, fail("Couldn’t reach GitHub: %v", err)
	}
	defer r.Body.Close()
	if r.StatusCode != http.StatusOK {
		return nil, fail("Couldn’t download %s: %s", address, r.Status)
	}
	data, err := io.ReadAll(io.LimitReader(r.Body, most+1))
	if err != nil {
		return nil, fail("The download of %s was cut off: %v", address, err)
	}
	if int64(len(data)) > most {
		return nil, fail("%s is too big.", address)
	}
	return data, nil
}

func newestRelease(ctx context.Context) (r release, err error) {
	if updatesFrom == "" {
		return r, fail("This companion was built without updates.")
	}
	ctx, stop := context.WithTimeout(ctx, 30*time.Second)
	defer stop()
	data, err := download(ctx, updatesFrom+"/companion.json", 1<<16)
	if err != nil {
		return r, err
	}
	if json.Unmarshal(data, &r) != nil || r.Version == "" || (strings.HasPrefix(updatesFrom, "https:") && !strings.HasPrefix(r.From, "https://")) {
		return r, fail("What GitHub says about the newest companion can’t be read.")
	}
	return r, nil
}

// What the program for this system is called in a release, as in install.sh and install.ps1.
func downloadName() string {
	return "companion-" + strings.Replace(runtime.GOOS, "darwin", "macos", 1) + "-" + runtime.GOARCH + path.Ext(programName)
}

// What a companion on disk says it is; "" when it can't be run.
func versionOf(program string) string {
	ctx, stop := context.WithTimeout(context.Background(), 20*time.Second)
	defer stop()
	cmd := exec.CommandContext(ctx, program, "version")
	asGroup(cmd)
	out, err := cmd.Output()
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(out))
}

// Puts the newest companion in the installed one's place, if it is newer. Returns the version that
// is there then, and whether it was just put in. By itself it stays with what the extension here
// understands (anyWire false); `tuffagent update` takes whatever is newest.
func update(ctx context.Context, anyWire bool) (now string, done bool, err error) {
	if !exists(programPath()) {
		return "", false, fail("The companion isn’t installed here. See tuffagent help.")
	}
	// Each browser has one of these running: one at a time.
	guard, err := os.OpenFile(updateLockPath(), os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return "", false, err
	}
	defer guard.Close()
	if err := lockFile(guard); err != nil {
		return "", false, err
	}
	// What is on disk counts, which can be newer than the one running.
	now = versionOf(programPath())
	newest, err := newestRelease(ctx)
	if err != nil {
		return now, false, err
	}
	if !isOlder(now, newest.Version) || (newest.Wire != wire && !anyWire) {
		return now, false, nil
	}
	name := downloadName()
	want := newest.Programs[name]
	if want == "" {
		return now, false, fail("There is no %s in version %s.", name, newest.Version)
	}
	ctx, stop := context.WithTimeout(ctx, 10*time.Minute)
	defer stop()
	data, err := download(ctx, newest.From+"/"+name, maxProgram)
	if err != nil {
		return now, false, err
	}
	if sum := sha256.Sum256(data); hex.EncodeToString(sum[:]) != want {
		return now, false, fail("The download isn’t what it should be, so nothing was changed.")
	}
	// Beside the old one, so that it can be moved into place whole. Tried before it is.
	fresh := filepath.Join(filepath.Dir(programPath()), "new-"+programName)
	defer os.Remove(fresh)
	if err := writeWhole(fresh, data, 0o755); err != nil {
		return now, false, err
	}
	trustDownload(fresh)
	if said := versionOf(fresh); said != newest.Version {
		return now, false, fail("The new companion doesn’t start here, so nothing was changed.")
	}
	if err := swapIn(fresh); err != nil {
		return now, false, fail("Couldn’t put the companion at %s: %v", programPath(), err)
	}
	// The commands Raycast was given are the new version's to write.
	if raycastAdded() {
		cmd := exec.Command(programPath(), "raycast")
		asGroup(cmd)
		_ = cmd.Run()
	}
	return newest.Version, true, nil
}

// Moves the new program to the installed one's place. Whatever happens, there is one there after.
func swapIn(fresh string) error {
	if os.Rename(fresh, programPath()) == nil {
		return nil
	}
	old, err := os.ReadFile(programPath())
	if err != nil {
		return err
	}
	// Windows doesn't let one that is running be replaced, only moved. And a virus scanner can hold
	// on to the new one for a moment.
	moveAside()
	for range 20 {
		if err = os.Rename(fresh, programPath()); err == nil {
			return nil
		}
		time.Sleep(250 * time.Millisecond)
	}
	if !exists(programPath()) {
		err = errors.Join(err, writeWhole(programPath(), old, 0o755))
	}
	return err
}

// update, with how it went kept.
func updateAndSay(ctx context.Context, anyWire bool) (string, bool, error) {
	now, done, err := update(ctx, anyWire)
	state := updateState{At: time.Now()}
	if err != nil {
		state.Error = err.Error()
	}
	if data, e := encode(state); e == nil && exists(home()) {
		_ = writeWhole(updateStatePath(), data, 0o600)
	}
	return now, done, err
}

// Whether the program running is the installed one, or was before it was replaced. One built from
// source and run from there leaves the installed one alone.
func isInstalled() bool {
	running, err := os.Executable()
	if err != nil {
		return false
	}
	here, err := os.Stat(running)
	if err != nil {
		return false
	}
	there, err := os.Stat(programPath())
	return err == nil && os.SameFile(here, there)
}

func updatesItself() bool { return updatesFrom != "" && !exists(noUpdatesPath()) && isInstalled() }

// Runs beside the host until `over`.
func keepUpdated(over <-chan struct{}) {
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	go func() {
		select {
		case <-over:
			stop()
		case <-ctx.Done():
		}
	}()
	for {
		if updatesItself() && updateDue(readUpdateState(), time.Now()) {
			_, _, _ = updateAndSay(ctx, false)
		}
		select {
		case <-over:
			return
		case <-time.After(10 * time.Minute):
		}
	}
}

// tuffagent update [on | off]
func updateCommand(words []string) error {
	if len(words) == 0 {
		now, done, err := updateAndSay(context.Background(), true)
		if err != nil {
			return err
		}
		if done {
			say(fmt.Sprintf("Updated to %s. An open browser changes to it once no task is running.", now))
		} else {
			say(now + " is the newest.")
		}
		return nil
	}
	switch words[0] {
	case "on":
		if err := os.Remove(noUpdatesPath()); err != nil && !os.IsNotExist(err) {
			return err
		}
		say("It keeps itself up to date.")
	case "off":
		if err := makePrivate(home()); err != nil {
			return err
		}
		if err := writeWhole(noUpdatesPath(), nil, 0o600); err != nil {
			return err
		}
		say("It no longer updates by itself. To do it yourself: tuffagent update")
	default:
		return fail("Say update, update on or update off. See tuffagent help.")
	}
	return nil
}
