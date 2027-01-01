package main

import (
	"os"
	"path/filepath"
	"syscall"

	"golang.org/x/sys/unix"
)

func xdg(name, usual string) string {
	if set := os.Getenv(name); filepath.IsAbs(set) {
		return set
	}
	return filepath.Join(userHome(), usual)
}

func defaultHome() string { return filepath.Join(xdg("XDG_DATA_HOME", ".local/share"), "tuffagent") }

func trustDownload(string) {}

func peerUser(fd int) (int, error) {
	who, err := unix.GetsockoptUcred(fd, unix.SOL_SOCKET, unix.SO_PEERCRED)
	if err != nil {
		return -1, err
	}
	return int(who.Uid), nil
}

func browserPlaces() (all []place) {
	config := xdg("XDG_CONFIG_HOME", ".config")
	add := func(name, folder string) {
		path := filepath.Join(config, folder)
		all = append(all, place{name, path, filepath.Join(path, "NativeMessagingHosts"), chromeKind})
	}
	add("Chrome", "google-chrome")
	add("Chrome Beta", "google-chrome-beta")
	add("Chrome Dev", "google-chrome-unstable")
	add("Chrome for Testing", "google-chrome-for-testing")
	add("Chromium", "chromium")
	add("Edge", "microsoft-edge")
	add("Edge Beta", "microsoft-edge-beta")
	add("Edge Dev", "microsoft-edge-dev")
	add("Brave", "BraveSoftware/Brave-Browser")
	add("Vivaldi", "vivaldi")
	add("Opera", "opera")
	// Firefox keeps to ~/.mozilla where there is one, and since 147 to the config folder where there
	// isn't, though it only looks for manifests there since 164. Never make ~/.mozilla: Firefox
	// takes it for its old home, and the user's profile in the new one would seem to be gone.
	for _, f := range []string{filepath.Join(userHome(), ".mozilla"), filepath.Join(config, "mozilla")} {
		all = append(all, place{"Firefox", f, filepath.Join(f, "native-messaging-hosts"), firefoxKind})
	}
	return all
}

// ── Raycast ──

// There is none for Linux.
const raycastKind = ""

func raycastHere() bool { return false }

// ── 1Password's library ──

func libraryPaths() []string {
	const file = "libop_sdk_ipc_client.so"
	return []string{"/opt/1Password/" + file, "/usr/share/1password/" + file, "/snap/1password/current/" + file, "/snap/1password/current/opt/1Password/" + file}
}

func accountStores() []string {
	return []string{filepath.Join(xdg("XDG_CONFIG_HOME", ".config"), "1Password", "1password.sqlite")}
}

var sqliteLibraries = []string{"libsqlite3.so.0", "libsqlite3.so"}

// Nothing on Linux says who signed a library. What can be told is that only root could have put
// it there: the file and every folder above it are root's, and nobody else can write to them.
func isOnePasswords(path string) bool {
	path, err := filepath.EvalSymlinks(path)
	if err != nil || !filepath.IsAbs(path) {
		return false
	}
	for {
		info, err := os.Lstat(path)
		if err != nil {
			return false
		}
		owner, ok := info.Sys().(*syscall.Stat_t)
		if !ok || owner.Uid != 0 || info.Mode().Perm()&0o022 != 0 {
			return false
		}
		if path == "/" {
			return true
		}
		path = filepath.Dir(path)
	}
}

const notOnePasswords = "The 1Password app here could have been changed by someone other than root, so it wasn’t used."
