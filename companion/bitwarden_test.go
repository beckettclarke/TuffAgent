package main

import (
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
	"testing"
	"time"
)

// `bw` as 2026.11.2 answers, with one vault; `asked` is what it was started with.
type fakeBitwarden struct {
	password, session string
	fingerprint, out  bool
	asked             []string
	items             []string
}

func bitwardenEntry(n int, uri string, match string, more string) string {
	return fmt.Sprintf(`{"type":1,"reprompt":0,"id":"22222222-2222-4222-8222-%012d","object":"item","name":"Item %d","login":{"uris":[{"uri":%q,"match":%s}],"username":"ada","password":"hunter2-Hunter2","totp":null}%s}`, n, n, uri, match, more)
}

func (f *fakeBitwarden) run(_ time.Duration, variables, words []string) ([]byte, error) {
	f.asked = append(f.asked, strings.Join(words, " "))
	set := func(name string) string {
		for _, v := range variables {
			if value, ok := strings.CutPrefix(v, name+"="); ok {
				return value
			}
		}
		return ""
	}
	no := func(why string) ([]byte, error) {
		return []byte(fmt.Sprintf(`{"success":false,"message":%q}`, why)), nil
	}
	yes := func(data string) ([]byte, error) {
		return []byte("Unlocking…\n" + `{"success":true,"data":` + data + "}"), nil
	}
	open := f.session != "" && set("BW_SESSION") == f.session
	switch {
	case words[0] == "status" && f.out:
		return yes(`{"object":"template","template":{"serverUrl":null,"status":"unauthenticated"}}`)
	case words[0] == "status" && open:
		return yes(`{"object":"template","template":{"userEmail":"ada@example.test","status":"unlocked"}}`)
	case words[0] == "status":
		return yes(`{"object":"template","template":{"userEmail":"ada@example.test","status":"locked"}}`)
	case f.out:
		return no("You are not logged in.")
	case words[0] == "unlock":
		if len(words) == 1 && !f.fingerprint {
			return nil, nil // it asked for the password, and nobody was there
		}
		if len(words) > 1 && set(words[2]) != f.password {
			return no("Cryptography error, The decryption operation failed")
		}
		f.session += "k"
		return yes(`{"object":"message","raw":"` + f.session + `"}`)
	case !open:
		return no("Vault is locked.")
	case words[0] == "sync":
		return yes(`{"object":"message"}`)
	case words[0] == "list":
		return yes(`{"object":"list","data":[` + strings.Join(f.items, ",") + `]}`)
	case words[1] == "totp":
		return yes(`{"object":"string","data":"690034"}`)
	}
	for _, i := range f.items {
		if strings.Contains(i, words[2]) {
			return yes(i)
		}
	}
	return no("Not found.")
}

func withFake(f *fakeBitwarden) *bitwarden {
	b := newBitwarden()
	b.run = f.run
	return b
}
func entry(n int) string { return fmt.Sprintf("22222222-2222-4222-8222-%012d", n) }
func offeredIDs(got object) (ids []string) {
	for _, l := range got["logins"].([]object) {
		ids = append(ids, text(l, "id"))
	}
	return ids
}

func TestBitwardenSaysHowItStands(t *testing.T) {
	f := &fakeBitwarden{password: "right", out: true}
	b := withFake(f)
	stands := func(want string) {
		t.Helper()
		if got, err := b.status(); err != nil || got["state"] != want {
			t.Error(want, got, err)
		}
	}
	stands("out")
	if err := b.unlock("right"); codeOf(err) != "out" {
		t.Error(err)
	}
	f.out = false
	stands("locked")
	if err := b.unlock(""); err == nil || codeOf(err) != "locked" {
		t.Error("no fingerprint to unlock it with", err)
	}
	if err := b.unlock("wrong"); err == nil || codeOf(err) != "wrong" {
		t.Error(err)
	}
	stands("locked")
	if err := b.unlock("right"); err != nil {
		t.Error(err)
	}
	stands("unlocked")
	// The password is never a word on a command line.
	if strings.Contains(strings.Join(f.asked, "\n"), "right") || strings.Contains(strings.Join(f.asked, "\n"), "wrong") {
		t.Error(f.asked)
	}
	b.lock()
	stands("locked")
	b.run = func(time.Duration, []string, []string) ([]byte, error) { return nil, failAs("missing", "") }
	stands("missing")
}

func TestBitwardenLoginsStayWhereTheyBelong(t *testing.T) {
	page := "https://shop.test/login?token=secret#x"
	f := &fakeBitwarden{password: "p", session: "", items: []string{
		bitwardenEntry(1, "https://login.shop.test", "null", ""), // Bitwarden would, we don't: sideways
		bitwardenEntry(2, "https://www.shop.test/join", "null", ""),
		bitwardenEntry(3, "http://shop.test", "1", ""),
		bitwardenEntry(4, "https://shop.test/login", "2", ""),
		bitwardenEntry(5, "https://shop.test/log", "3", ""),
		bitwardenEntry(6, "^https://.*", "4", ""),
		bitwardenEntry(7, "https://shop.test", "5", ""),
		bitwardenEntry(8, "https://shop.test", "9", ""),
		bitwardenEntry(9, "https://shop.test", "0", `,"deletedDate":"2026-01-01"`),
		strings.Replace(bitwardenEntry(10, "https://shop.test", "0", ""), `"type":1`, `"type":2`, 1),
		strings.Replace(bitwardenEntry(11, "https://shop.test", "0", ""), `"reprompt":0`, `"reprompt":1`, 1),
		strings.Replace(bitwardenEntry(12, "shop.test", "null", ""), `"totp":null`, `"totp":"JBSWY3DPEHPK3PXP"`, 1),
		bitwardenEntry(13, "https://shop.test.evil.test", "2", ""),
		strings.Replace(bitwardenEntry(14, "https://shop.test", "0", ""), entry(14), "--session", 1),
	}}
	b := withFake(f)
	if _, err := b.find([]string{page}); err == nil || codeOf(err) != "locked" {
		t.Fatal(err)
	}
	if err := b.unlock("p"); err != nil {
		t.Fatal(err)
	}
	if _, err := b.get(entry(2), []string{page}, []string{"password"}); err == nil {
		t.Error("before it was offered")
	}
	got, err := b.find([]string{page})
	if want := []string{entry(2), entry(3), entry(4), entry(12)}; err != nil || !reflect.DeepEqual(offeredIDs(got), want) {
		t.Fatal(offeredIDs(got), err)
	}
	if data, _ := encode(got); strings.Contains(string(data), "hunter2") || strings.Contains(string(data), "JBSW") {
		t.Error("a secret in the list")
	}
	if strings.Contains(strings.Join(f.asked, "\n"), "secret") {
		t.Error("the page’s query is on a command line")
	}
	if got, err := b.get(entry(12), []string{page}, []string{"username", "password", "code", "notes"}); err != nil || !reflect.DeepEqual(got, object{"username": "ada", "password": "hunter2-Hunter2", "code": "690034"}) {
		t.Error(got, err)
	}
	if got, err := b.get(entry(2), []string{page}, []string{"code"}); err != nil || len(got) != 0 {
		t.Error("no code to give", got, err)
	}
	for _, x := range []struct {
		id   string
		urls []string
	}{{entry(2), []string{"https://b.test"}}, {entry(2), []string{"https://evil.test", page}}, {entry(2), nil}, {entry(2), []string{"http://shop.test"}}, {entry(1), []string{page}}, {entry(11), []string{page}}, {"--session", []string{page}}} {
		if got, err := b.get(x.id, x.urls, []string{"password"}); err == nil {
			t.Error(x, got)
		}
	}
	// Only one that asks for the master password each time: said, not used.
	f.items = f.items[10:11]
	if _, err := b.find([]string{page}); err == nil || codeOf(err) != "reprompt" {
		t.Error(err)
	}
	if _, err := b.find([]string{"http://shop.test"}); err == nil {
		t.Error("on http")
	}
}

func TestBitwardenUnlockedElsewhereIsUnlockedAgain(t *testing.T) {
	f := &fakeBitwarden{password: "p", fingerprint: true, items: []string{bitwardenEntry(1, "https://a.test", "null", "")}}
	b := withFake(f)
	if got, err := b.find([]string{"https://a.test"}); err != nil || len(offeredIDs(got)) != 1 {
		t.Fatal("with a fingerprint nothing is typed", got, err)
	}
	f.session = "another"
	if got, err := b.get(entry(1), []string{"https://a.test"}, []string{"password"}); err != nil || got["password"] != "hunter2-Hunter2" {
		t.Error(got, err)
	}
	b.lock()
	if _, err := b.get(entry(1), []string{"https://a.test"}, []string{"password"}); err == nil {
		t.Error("locked, what was offered is forgotten")
	}
}

func TestBitwardenAnswersOnlyWhatItKnows(t *testing.T) {
	b := withFake(&fakeBitwarden{password: "p"})
	if got := b.answer(object{"method": "bw.export"}); got["error"] == nil {
		t.Error(got)
	}
	got := b.answer(object{"method": "bw.unlock", "password": "p"})
	if data, _ := json.Marshal(got); got["result"] == nil || strings.Contains(string(data), `"k"`) {
		t.Error("unlocked, and the key stays here", string(data))
	}
}
