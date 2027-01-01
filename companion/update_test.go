package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func TestIsOlder(t *testing.T) {
	for _, c := range []struct {
		a, b string
		want bool
	}{{"0.9.0", "0.10.0", true}, {"0.10.0", "0.9.0", false}, {"1.0.0", "1.0.0", false}, {"1.0", "1.0.1", true}, {"", "0.0.1", true}, {"2.0.0", "1.9.9", false}} {
		if got := isOlder(c.a, c.b); got != c.want {
			t.Errorf("isOlder(%q, %q) is %v", c.a, c.b, got)
		}
	}
}

func TestWhenToLookForAnUpdate(t *testing.T) {
	now := time.Now()
	for _, c := range []struct {
		state updateState
		want  bool
	}{
		{updateState{}, true},
		{updateState{At: now.Add(-time.Hour)}, false},
		{updateState{At: now.Add(-7 * time.Hour)}, true},
		{updateState{At: now.Add(-time.Hour), Error: "offline"}, true},
		{updateState{At: now.Add(-time.Minute), Error: "offline"}, false},
		{updateState{At: now.Add(48 * time.Hour)}, true},
	} {
		if got := updateDue(c.state, now); got != c.want {
			t.Errorf("%+v: %v", c.state, got)
		}
	}
}

func TestAnUpdateIsCheckedAndPutInPlace(t *testing.T) {
	ownHome(t)
	fresh := filepath.Join(t.TempDir(), programName)
	if out, err := exec.Command("go", "build", "-ldflags", "-X main.version=99.0.0", "-o", fresh, ".").CombinedOutput(); err != nil {
		t.Fatalf("%v: %s", err, out)
	}
	data := must(os.ReadFile(fresh))
	sum := sha256.Sum256(data)
	name := "tuffagent-" + runtime.GOOS + "-" + runtime.GOARCH + path.Ext(programName)

	var says release
	var gives []byte
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/companion.json":
			w.Write(must(encode(says)))
		case "/" + name:
			w.Write(gives)
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	was := updatesFrom
	updatesFrom = server.URL
	defer func() { updatesFrom = was }()
	good := release{"99.0.0", wire, server.URL, map[string]string{name: hex.EncodeToString(sum[:])}}

	if _, _, err := update(context.Background(), false); err == nil {
		t.Fatal("put in where there is none")
	}
	os.MkdirAll(filepath.Dir(programPath()), 0o700)
	old := func() {
		t.Helper()
		if err := os.WriteFile(programPath(), []byte("old"), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	untouched := func(what, problem string) {
		t.Helper()
		_, done, err := update(context.Background(), false)
		if done || (problem == "") != (err == nil) || (err != nil && !strings.Contains(err.Error(), problem)) {
			t.Errorf("%s: %v %v", what, done, err)
		}
		if string(must(os.ReadFile(programPath()))) != "old" {
			t.Errorf("%s: the old one was touched", what)
		}
		if all := must(os.ReadDir(filepath.Dir(programPath()))); len(all) != 1 {
			t.Errorf("%s: left something behind: %v", what, all)
		}
	}
	old()
	says, gives = good, append([]byte("x"), data...)
	untouched("changed on the way", "isn’t what it should be")
	lie := []byte("not a program")
	lieSum := sha256.Sum256(lie)
	says.Programs, gives = map[string]string{name: hex.EncodeToString(lieSum[:])}, lie
	untouched("doesn’t start", "doesn’t start here")
	says, gives = good, data
	says.Programs = nil
	untouched("not for this system", "There is no "+name)
	says = good
	says.Wire = wire + 1
	untouched("speaks another way", "")
	says = release{}
	untouched("nothing sensible", "can’t be read")

	says = good
	if now, done, err := update(context.Background(), false); now != "99.0.0" || !done || err != nil {
		t.Fatal(now, done, err)
	}
	if got := versionOf(programPath()); got != "99.0.0" {
		t.Fatal("in its place is", got)
	}
	if now, done, err := update(context.Background(), false); now != "99.0.0" || done || err != nil {
		t.Fatal("again:", now, done, err)
	}
	says.Version = "98.0.0"
	if _, done, err := update(context.Background(), true); done || err != nil {
		t.Fatal("went back to an older one:", err)
	}
}

func TestThereIsStillAProgramWhenTheNewOneCantBeMoved(t *testing.T) {
	ownHome(t)
	os.MkdirAll(filepath.Dir(programPath()), 0o700)
	if err := os.WriteFile(programPath(), []byte("old"), 0o755); err != nil {
		t.Fatal(err)
	}
	if swapIn(filepath.Join(home(), "gone")) == nil {
		t.Error("moved nothing into place")
	}
	if got := string(must(os.ReadFile(programPath()))); got != "old" {
		t.Error("in its place is", got)
	}
}

func TestAnHttpsDownloadStaysHttps(t *testing.T) {
	plain := must(http.NewRequest("GET", "http://a.test/x", nil))
	secure := must(http.NewRequest("GET", "https://a.test/x", nil))
	if downloads.CheckRedirect(plain, []*http.Request{secure}) == nil {
		t.Error("sent on to http")
	}
	if err := downloads.CheckRedirect(secure, []*http.Request{secure}); err != nil {
		t.Error(err)
	}
}

func TestUpdatesCanBeTurnedOff(t *testing.T) {
	ownHome(t)
	if err := updateCommand([]string{"off"}); err != nil || !exists(noUpdatesPath()) {
		t.Fatal(err)
	}
	if err := updateCommand([]string{"on"}); err != nil || exists(noUpdatesPath()) {
		t.Fatal(err)
	}
	if updateCommand([]string{"maybe"}) == nil {
		t.Error("took anything")
	}
	// The tests' own program isn't the installed one, so it changes nothing by itself.
	if updatesItself() {
		t.Error("would update")
	}
}
