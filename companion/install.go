package main

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

// Tells browsers where the companion is, with a native messaging manifest for each kind.
// Where those go is each system's own business: install_unix.go, os_windows.go.

type kind int

const (
	chromeKind kind = iota
	firefoxKind
	tuffKind
)

var chromeID = regexp.MustCompile(`^[a-p]{32}$`)

// Tuff names an extension loaded from a folder in its own way.
var anyID = regexp.MustCompile(`^[A-Za-z0-9@._{}-]{3,80}$`)

// The manifest for one kind of browser: the ids already allowed, the store's and `ids`.
func manifestFor(k kind, program string, ids []string, existing object) object {
	out := object{"name": hostName, "description": "TuffAgent companion", "path": program, "type": "stdio"}
	if k != firefoxKind {
		all := append([]string{storeID}, ids...)
		had, _ := existing["allowed_origins"].([]any)
		for _, o := range had {
			s, _ := o.(string)
			all = append(all, strings.TrimSuffix(strings.TrimPrefix(s, "chrome-extension://"), "/"))
		}
		slices.Sort(all)
		origins := []string{}
		for _, id := range slices.Compact(all) {
			// Chrome turns down a manifest with an id it can't read, so it only gets its own kind.
			if chromeID.MatchString(id) || (k == tuffKind && anyID.MatchString(id) && id != geckoID) {
				origins = append(origins, "chrome-extension://"+id+"/")
			}
		}
		out["allowed_origins"] = origins
	}
	if k != chromeKind {
		out["allowed_extensions"] = []string{geckoID}
	}
	return out
}

func writeManifest(path string, k kind, ids []string) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	had, _ := os.ReadFile(path)
	return writeWhole(path, []byte(pretty(manifestFor(k, programPath(), ids, decode(had)))), 0o644)
}

// Copies this program to a place that stays put, and writes the manifests. Returns the browsers done.
func install(ids, folders []string) ([]string, error) {
	for _, id := range ids {
		if !anyID.MatchString(id) {
			return nil, fail("“%s” isn’t an extension ID.", id)
		}
	}
	for _, folder := range []string{home(), filepath.Dir(programPath())} {
		if err := makePrivate(folder); err != nil {
			return nil, err
		}
	}
	running, err := os.Executable()
	if err != nil {
		return nil, fail("Couldn’t find this program’s own file: %v", err)
	}
	here, err := os.Stat(running)
	if err != nil {
		return nil, err
	}
	if there, err := os.Stat(programPath()); err != nil || !os.SameFile(here, there) {
		data, err := os.ReadFile(running)
		if err != nil {
			return nil, err
		}
		// Moved into place whole: overwriting a program that is running would end it.
		moveAside()
		if err := writeWhole(programPath(), data, 0o755); err != nil {
			return nil, fail("Couldn’t put the companion at %s: %v", programPath(), err)
		}
	}
	// The commands Raycast was given are this version's too.
	if raycastAdded() {
		if err := addRaycast(); err != nil {
			return nil, err
		}
	}
	done, err := register(ids, folders)
	if err == nil && len(done) == 0 {
		err = fail("No supported browser was found.")
	}
	return done, err
}

// Takes away everything install and pairing made.
func uninstall() []string {
	done := unregister()
	// Only what is ours, by name: the folder itself may hold something else.
	_ = os.RemoveAll(socketsPath())
	_ = os.Remove(tokensPath())
	_ = os.Remove(serversPath())
	_ = os.Remove(filepath.Join(home(), "tokens.lock"))
	for _, f := range []string{updateStatePath(), updateLockPath(), noUpdatesPath()} {
		_ = os.Remove(f)
	}
	removeRaycast()
	if err := os.Remove(programPath()); err != nil && !os.IsNotExist(err) {
		// Windows doesn't delete a program that is running, which this one may be.
		moveAside()
		if exists(programPath()) {
			note(fmt.Sprintf("Couldn’t delete %s: %v", programPath(), err))
		}
	}
	_ = os.Remove(filepath.Dir(programPath()))
	_ = os.Remove(home())
	return done
}
