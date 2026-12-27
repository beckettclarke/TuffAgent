package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
)

func TestRaycastCommands(t *testing.T) {
	ownHome(t)
	if raycastKind == "" {
		if addRaycast() == nil || len(raycastScripts()) != 1 {
			t.Error("there is no Raycast here")
		}
		return
	}
	own := filepath.Join(raycastPath(), "mine.txt")
	if raycastAdded() || addRaycast() != nil || !raycastAdded() || os.WriteFile(own, nil, 0o600) != nil {
		t.Fatal("not added")
	}
	for _, name := range []string{"run-task", "tasks", "stop-tasks"} {
		data := string(must(os.ReadFile(filepath.Join(raycastPath(), name+raycastKind))))
		for _, field := range []string{"schemaVersion 1", "title ", "mode "} {
			if !strings.Contains(data, "# @raycast."+field) {
				t.Error(name, field)
			}
		}
	}
	list := decode(must(os.ReadFile(filepath.Join(raycastPath(), raycastServers))))
	if text(list["mcpServers"].(object)["tuffagent"].(object), "command") != programPath() {
		t.Error(list)
	}
	removeRaycast()
	if left, _ := filepath.Glob(filepath.Join(raycastPath(), "*")); !slices.Equal(left, []string{own}) {
		t.Error(left)
	}
}

// The real script, with a program in place of ours that says what it was given.
func TestTheRaycastScriptPassesTheTaskAsItIs(t *testing.T) {
	if runtime.GOOS != "darwin" {
		t.Skip("a shell script for macOS")
	}
	ownHome(t)
	if err := os.MkdirAll(filepath.Dir(programPath()), 0o700); err != nil || addRaycast() != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(programPath(), []byte("#!/bin/sh\nfor a; do printf '[%s]' \"$a\"; done\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	for _, x := range [][3]string{
		{`--as "Me" $(id) 'x'`, "", `[run][--as][Raycast][--stay][--][--as "Me" $(id) 'x']`},
		{"look", "shop.test/a b", `[run][--as][Raycast][--stay][--url][https://shop.test/a b][--][look]`},
		{"look", "http://a.test", `[run][--as][Raycast][--stay][--url][http://a.test][--][look]`},
	} {
		if out := string(must(exec.Command(filepath.Join(raycastPath(), "run-task.sh"), x[0], x[1]).Output())); out != x[2] {
			t.Error(out)
		}
	}
}
