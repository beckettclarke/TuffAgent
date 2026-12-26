package main

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
)

// Firefox takes ~/.mozilla for its old home: made by us, the user's profile would seem gone.
func TestFirefoxsOldFolderIsNeverMade(t *testing.T) {
	ownHome(t)
	user := t.TempDir()
	t.Setenv("HOME", user)
	t.Setenv("XDG_CONFIG_HOME", "")
	for _, f := range []string{".config/mozilla/firefox", ".config/google-chrome"} {
		if err := os.MkdirAll(filepath.Join(user, f), 0o700); err != nil {
			t.Fatal(err)
		}
	}
	if done := must(install(nil, nil)); !slices.Equal(done, []string{"Chrome", "Firefox"}) {
		t.Error(done)
	}
	for _, f := range []string{"google-chrome/NativeMessagingHosts", "mozilla/native-messaging-hosts"} {
		if !exists(filepath.Join(user, ".config", f, hostName+".json")) {
			t.Error("nothing in", f)
		}
	}
	if exists(filepath.Join(user, ".mozilla")) {
		t.Error("made ~/.mozilla")
	}
	if done := uninstall(); !slices.Equal(done, []string{"Chrome", "Firefox"}) || exists(home()) {
		t.Error("not all gone:", done)
	}
}

func TestOnlyRootsFilesAreTrusted(t *testing.T) {
	if !isOnePasswords("/etc/passwd") {
		t.Error("root’s own file")
	}
	if isOnePasswords("/tmp") {
		t.Error("where anyone can write")
	}
}
