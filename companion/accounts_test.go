package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/ebitengine/purego"
)

// A database shaped like the 1Password app's, with a key in it that has to stay there.
func fakeAccounts(t *testing.T, journal string, rows ...string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "a folder #1", "1password.sqlite")
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	s, err := loadSQLite()
	if err != nil {
		t.Fatal(err)
	}
	var library uintptr
	for _, name := range sqliteLibraries {
		if library, err = openLibrary(name); err == nil {
			break
		}
	}
	at, err := librarySymbol(library, "sqlite3_exec")
	if err != nil {
		t.Fatal(err)
	}
	var exec func(db uintptr, script string, a, b, c uintptr) int32
	purego.RegisterFunc(&exec, at)
	var db uintptr
	if code := s.open(path, &db, 0x2|0x4, 0); code != 0 {
		t.Fatal(code)
	}
	script := "PRAGMA journal_mode=" + journal + "; CREATE TABLE accounts (account_uuid TEXT PRIMARY KEY NOT NULL, data BLOB NOT NULL);"
	for _, r := range rows {
		id, data, _ := strings.Cut(r, " ")
		script += "INSERT INTO accounts VALUES ('" + id + "', CAST('" + data + "' AS BLOB));"
	}
	if code := exec(db, script, 0, 0, 0); code != 0 {
		t.Fatal(code)
	}
	// Still open, as it is while the app runs.
	t.Cleanup(func() { s.close(db) })
	return path
}

func TestFindsTheNamesOfOnePasswordsAccounts(t *testing.T) {
	for _, journal := range []string{"WAL", "DELETE"} {
		path := fakeAccounts(t, journal,
			`BBB {"team_name":"The Lovelace family","user_name":"Ada","sign_in_url":"https://lovelace.1password.com/","secret_key":"A3-SECRET"}`,
			`AAA {"team_name":"","user_name":"Ada Lovelace","sign_in_url":"https://my.1password.com","secret_key":"A3-SECRET"}`,
			`CCC {"secret_key":"A3-SECRET"}`)
		all, err := readAccounts(path)
		if err != nil {
			t.Fatal(journal, err)
		}
		got := pretty(all)
		if strings.Contains(got, "SECRET") {
			t.Error("a key came along")
		}
		want := `[{"address":"my.1password.com","id":"AAA","name":"Ada Lovelace"},{"address":"","id":"CCC","name":"CCC"},{"address":"lovelace.1password.com","id":"BBB","name":"The Lovelace family"}]`
		if data, _ := encode(all); string(data) != want {
			t.Error(journal, string(data))
		}
	}
}

func TestSaysWhyThereAreNoAccountNames(t *testing.T) {
	if _, err := readAccounts(fakeAccounts(t, "DELETE")); codeOf(err) != "none" {
		t.Error(err)
	}
	other := filepath.Join(t.TempDir(), "x")
	_ = os.WriteFile(other, []byte("not a database, but long enough to be looked at as one"), 0o600)
	if _, err := readAccounts(other); err != errNoAccountNames {
		t.Error(err)
	}
	was := standInAccounts
	defer func() { standInAccounts = was }()
	standInAccounts = func() string { return filepath.Join(t.TempDir(), "missing") }
	if _, err := onePasswordAccounts(); codeOf(err) != "none" {
		t.Error(err)
	}
}
