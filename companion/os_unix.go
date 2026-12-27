//go:build !windows

package main

import (
	"net"
	"os"
	"os/exec"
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
