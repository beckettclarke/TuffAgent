package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/sys/windows/registry"
)

func TestInstallsInTheRegistryAndLeavesNothing(t *testing.T) {
	ownHome(t)
	if done := must(install(nil, nil)); len(done) == 0 {
		t.Fatal(done)
	}
	for _, r := range registryKeys {
		key, err := registry.OpenKey(registry.CURRENT_USER, r.path+`\`+hostName, registry.QUERY_VALUE)
		if err != nil {
			t.Fatal(r.path, err)
		}
		at, _, err := key.GetStringValue("")
		key.Close()
		if err != nil || text(decode(must(os.ReadFile(at))), "path") != programPath() {
			t.Error(r.path, at, err)
		}
	}
	// Again over itself, as an update does.
	must(install(nil, nil))
	uninstall()
	for _, r := range registryKeys {
		if key, err := registry.OpenKey(registry.CURRENT_USER, r.path+`\`+hostName, registry.QUERY_VALUE); err == nil {
			key.Close()
			t.Error("still in the registry:", r.path)
		}
	}
	if exists(home()) {
		left, _ := filepath.Glob(filepath.Join(home(), "*", "*"))
		t.Error("left behind:", left)
	}
}

func TestOldProgramsAreClearedAway(t *testing.T) {
	ownHome(t)
	t.Setenv("TMP", t.TempDir())
	old := filepath.Join(os.TempDir(), "tuffagent.1.old")
	if err := os.WriteFile(old, []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	clearAside()
	if exists(old) {
		t.Error("still there")
	}
}

func TestReadsWhoSignedAFile(t *testing.T) {
	edge, _ := filepath.Glob(filepath.Join(os.Getenv("ProgramFiles(x86)"), `Microsoft\Edge\Application\msedge.exe`))
	if len(edge) == 0 {
		t.Skip("Edge isn’t here")
	}
	if who, err := signer(edge[0]); !strings.HasPrefix(who, "Microsoft") {
		t.Error(who, err)
	}
	if isOnePasswords(edge[0]) {
		t.Error("signed, but not by 1Password")
	}
}
