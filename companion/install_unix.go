//go:build !windows

package main

import (
	"os"
	"path/filepath"
)

// A browser that would be here if `folder` is, and where it looks for manifests.
type place struct {
	name, folder, hosts string
	kind                kind
}

func register(ids, folders []string) (done []string, err error) {
	var places []place
	for _, f := range folders {
		places = append(places, place{f, "/", f, chromeKind})
	}
	if len(folders) == 0 {
		places = browserPlaces()
	}
	for _, p := range places {
		// Only browsers that are here.
		if !exists(p.folder) {
			continue
		}
		if err := writeManifest(filepath.Join(p.hosts, hostName+".json"), p.kind, ids); err != nil {
			return done, err
		}
		done = append(done, p.name)
	}
	return done, nil
}

func unregister() (done []string) {
	for _, p := range browserPlaces() {
		if os.Remove(filepath.Join(p.hosts, hostName+".json")) == nil {
			done = append(done, p.name)
		}
	}
	return done
}

// A running program can be replaced here.
func moveAside()  {}
func clearAside() {}
