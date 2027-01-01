package main

import (
	"os/exec"
	"path/filepath"

	"golang.org/x/sys/unix"
)

func defaultHome() string { return filepath.Join(userHome(), "Library/Application Support/TuffAgent") }

// macOS can mark what a program started by a browser writes as a download from the web, and then
// won't run it. Only for a file whose checksum was just checked.
func trustDownload(path string) { _ = unix.Removexattr(path, "com.apple.quarantine") }

func peerUser(fd int) (int, error) {
	who, err := unix.GetsockoptXucred(fd, unix.SOL_LOCAL, unix.LOCAL_PEERCRED)
	if err != nil {
		return -1, err
	}
	return int(who.Uid), nil
}

func browserPlaces() (all []place) {
	add := func(name, folder string, k kind) {
		path := filepath.Join(userHome(), "Library/Application Support", folder)
		all = append(all, place{name, path, filepath.Join(path, "NativeMessagingHosts"), k})
	}
	add("Tuff", "TuffBrowser", tuffKind)
	add("Chrome", "Google/Chrome", chromeKind)
	add("Chrome Beta", "Google/Chrome Beta", chromeKind)
	add("Chrome Dev", "Google/Chrome Dev", chromeKind)
	add("Chrome Canary", "Google/Chrome Canary", chromeKind)
	add("Chrome for Testing", "Google/Chrome for Testing", chromeKind)
	add("Chromium", "Chromium", chromeKind)
	add("Edge", "Microsoft Edge", chromeKind)
	add("Edge Beta", "Microsoft Edge Beta", chromeKind)
	add("Edge Dev", "Microsoft Edge Dev", chromeKind)
	add("Edge Canary", "Microsoft Edge Canary", chromeKind)
	add("Brave", "BraveSoftware/Brave-Browser", chromeKind)
	add("Arc", "Arc/User Data", chromeKind)
	add("Vivaldi", "Vivaldi", chromeKind)
	add("Opera", "com.operasoftware.Opera", chromeKind)
	add("Firefox", "Mozilla", firefoxKind)
	return all
}

// ── Raycast ──

const raycastKind = ".sh"

func raycastHere() bool {
	return exists("/Applications/Raycast.app") || exists(filepath.Join(userHome(), "Applications/Raycast.app"))
}

// ── 1Password's library ──

func libraryPaths() []string {
	const inside = "1Password.app/Contents/Frameworks/libop_sdk_ipc_client.dylib"
	return []string{filepath.Join("/Applications", inside), filepath.Join(userHome(), "Applications", inside)}
}

// Its list of accounts, in a folder macOS asks the user about before anyone else opens it.
func accountStores() []string {
	return []string{filepath.Join(userHome(), "Library/Group Containers/2BUA8C4S2C.com.1password/Library/Application Support/1Password/Data/1password.sqlite")}
}

var sqliteLibraries = []string{"/usr/lib/libsqlite3.dylib"}

// 1Password's team at Apple.
const onePasswordTeam = "2BUA8C4S2C"

// Whether it is signed by 1Password, with a certificate from Apple.
func isOnePasswords(path string) bool {
	return exec.Command("/usr/bin/codesign", "--verify", "--strict",
		"-R=anchor apple generic and certificate leaf[subject.OU] = \""+onePasswordTeam+"\"", path).Run() == nil
}

const notOnePasswords = "The 1Password app here isn’t signed by 1Password, so it wasn’t used."
