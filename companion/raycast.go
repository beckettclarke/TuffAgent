package main

import (
	"embed"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// Commands for Raycast: scripts in a folder of ours, which the user adds to Raycast as a script
// directory. They run this program's own command line, so what they start is paired, limited and
// approved like any other agent's (docs/invariants/companion.md).
//
//go:embed raycast
var raycastFiles embed.FS

func raycastPath() string { return filepath.Join(home(), "raycast") }

// Raycast AI takes this one: its Import MCP Servers command reads the file.
const raycastServers = "mcp.json"

// The files that are for this system, by name.
func raycastScripts() map[string][]byte {
	out := map[string][]byte{}
	all, _ := fs.ReadDir(raycastFiles, "raycast")
	for _, f := range all {
		if ext := filepath.Ext(f.Name()); ext == ".png" || (raycastKind != "" && ext == raycastKind) {
			out[f.Name()], _ = raycastFiles.ReadFile("raycast/" + f.Name())
		}
	}
	return out
}

func raycastAdded() bool { return exists(filepath.Join(raycastPath(), "run-task"+raycastKind)) }

func addRaycast() error {
	if raycastKind == "" {
		return fail("Raycast is only for macOS and Windows.")
	}
	for _, folder := range []string{home(), raycastPath()} {
		if err := makePrivate(folder); err != nil {
			return err
		}
	}
	files := raycastScripts()
	files[raycastServers] = []byte(pretty(object{"mcpServers": object{"tuffagent": object{"command": programPath(), "args": []string{"mcp"}}}}))
	for name, data := range files {
		mode := os.FileMode(0o644)
		if filepath.Ext(name) == raycastKind {
			mode = 0o755
		}
		if err := writeWhole(filepath.Join(raycastPath(), name), data, mode); err != nil {
			return fail("Couldn’t write to %s: %v", raycastPath(), err)
		}
	}
	return nil
}

// Only what is ours: the user may keep scripts of their own there.
func removeRaycast() {
	for name := range raycastScripts() {
		_ = os.Remove(filepath.Join(raycastPath(), name))
	}
	_ = os.Remove(filepath.Join(raycastPath(), raycastServers))
	_ = os.Remove(raycastPath())
}

// The extension's questions about it: "raycast.status", "raycast.add" and "raycast.remove".
func answerRaycast(m object) object {
	switch strings.TrimPrefix(text(m, "method"), "raycast.") {
	case "add":
		if err := addRaycast(); err != nil {
			return object{"error": object{"code": codeOf(err), "message": err.Error()}}
		}
	case "remove":
		removeRaycast()
	case "status":
	default:
		return object{"error": object{"code": "failed", "message": "The companion doesn’t know that. Update it."}}
	}
	return object{"result": object{"here": raycastHere(), "added": raycastAdded(), "folder": raycastPath()}}
}
