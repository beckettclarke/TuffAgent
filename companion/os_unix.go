//go:build !windows

package main

import (
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"syscall"

	"github.com/ebitengine/purego"
)

const (
	programName       = "tuffagent"
	connectionRefused = syscall.ECONNREFUSED
)

// Makes a folder only this user can open.
func makePrivate(folder string) error {
	if err := os.MkdirAll(folder, 0o700); err != nil {
		return err
	}
	return os.Chmod(folder, 0o700)
}

// Until the file is closed.
func lockFile(f *os.File) error { return syscall.Flock(int(f.Fd()), syscall.LOCK_EX) }

func listenPrivately(path string) (net.Listener, error) {
	// Nobody else may connect, not even for the moment before a chmod.
	old := syscall.Umask(0o177)
	defer syscall.Umask(old)
	return net.Listen("unix", path)
}

// So that what it starts ends with it.
func asGroup(cmd *exec.Cmd) { cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true} }
func endGroup(cmd *exec.Cmd) {
	if cmd.Process != nil {
		_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
	}
}

// Whether the program at the other end belongs to this user.
func sameUser(c net.Conn) bool {
	raw, err := c.(*net.UnixConn).SyscallConn()
	if err != nil {
		return false
	}
	same := false
	err = raw.Control(func(fd uintptr) {
		user, err := peerUser(int(fd))
		same = err == nil && user == os.Getuid()
	})
	return err == nil && same
}

func openLibrary(path string) (uintptr, error) {
	return purego.Dlopen(path, purego.RTLD_NOW|purego.RTLD_LOCAL)
}
func librarySymbol(library uintptr, name string) (uintptr, error) { return purego.Dlsym(library, name) }

// Where people's command-line tools are, for a program a browser started: its PATH has next to none of them.
func toolFolders() (all []string) {
	all = []string{"/opt/homebrew/bin", "/usr/local/bin", "/home/linuxbrew/.linuxbrew/bin", "/snap/bin", "/run/current-system/sw/bin"}
	for _, f := range []string{".local/bin", ".npm-global/bin", ".volta/bin", ".bun/bin", ".asdf/shims", ".local/share/mise/shims", ".nix-profile/bin", "Library/pnpm", ".local/share/pnpm"} {
		all = append(all, filepath.Join(userHome(), f))
	}
	// Node's version managers have a folder for each version: the newest first, near enough.
	for _, f := range []string{".nvm/versions/node/*/bin", ".local/share/fnm/node-versions/*/installation/bin", "Library/Application Support/fnm/node-versions/*/installation/bin"} {
		found, _ := filepath.Glob(filepath.Join(userHome(), f))
		slices.Reverse(found)
		all = append(all, found...)
	}
	return all
}

// How to start Bitwarden's command-line tool; nil when it isn't here.
func findBitwarden() []string {
	if path, err := exec.LookPath("bw"); err == nil && filepath.IsAbs(path) {
		return []string{path}
	}
	for _, f := range toolFolders() {
		if path, err := exec.LookPath(filepath.Join(f, "bw")); err == nil {
			return []string{path}
		}
	}
	return nil
}
