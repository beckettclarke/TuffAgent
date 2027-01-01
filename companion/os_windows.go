package main

import (
	"crypto/x509"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

const (
	programName       = "tuffagent.exe"
	connectionRefused = windows.WSAECONNREFUSED
)

func trustDownload(string) {}

func localData() string {
	if set := os.Getenv("LOCALAPPDATA"); filepath.IsAbs(set) {
		return set
	}
	return filepath.Join(userHome(), "AppData", "Local")
}

func defaultHome() string { return filepath.Join(localData(), "TuffAgent") }

// Makes a folder only this user, and Windows itself, can open.
func makePrivate(folder string) error {
	if err := os.MkdirAll(folder, 0o700); err != nil {
		return err
	}
	me, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		return err
	}
	rules, err := windows.SecurityDescriptorFromString("D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;" + me.User.Sid.String() + ")")
	if err != nil {
		return err
	}
	list, _, err := rules.DACL()
	if err != nil {
		return err
	}
	return windows.SetNamedSecurityInfo(folder, windows.SE_FILE_OBJECT,
		windows.DACL_SECURITY_INFORMATION|windows.PROTECTED_DACL_SECURITY_INFORMATION, nil, nil, list, nil)
}

// Until the file is closed.
func lockFile(f *os.File) error {
	return windows.LockFileEx(windows.Handle(f.Fd()), windows.LOCKFILE_EXCLUSIVE_LOCK, 0, 1, 0, new(windows.Overlapped))
}

// The folder it is in is private, and connecting takes the right to write to the file.
// Without a window of its own.
func asGroup(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
}

// npx and its like are scripts that start the server proper: taskkill ends those too.
func endGroup(cmd *exec.Cmd) {
	if cmd.Process != nil {
		kill := exec.Command(filepath.Join(os.Getenv("SystemRoot"), "System32", "taskkill.exe"), "/T", "/F", "/PID", strconv.Itoa(cmd.Process.Pid))
		asGroup(kill)
		_ = kill.Run()
		_ = cmd.Process.Kill()
	}
}

func listenPrivately(path string) (net.Listener, error) { return net.Listen("unix", path) }

// Whether the program at the other end belongs to this user.
func sameUser(c net.Conn) bool {
	raw, err := c.(*net.UnixConn).SyscallConn()
	if err != nil {
		return false
	}
	const getPeerPID = 0x58000100 // SIO_AF_UNIX_GETPEERPID
	var pid, size uint32
	var asked error
	err = raw.Control(func(fd uintptr) {
		asked = windows.WSAIoctl(windows.Handle(fd), getPeerPID, nil, 0, (*byte)(unsafe.Pointer(&pid)), 4, &size, nil, 0)
	})
	if err != nil || asked != nil {
		return false
	}
	process, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
	if err != nil {
		return false
	}
	defer windows.CloseHandle(process)
	var token windows.Token
	if windows.OpenProcessToken(process, windows.TOKEN_QUERY, &token) != nil {
		return false
	}
	defer token.Close()
	them, err := token.GetTokenUser()
	if err != nil {
		return false
	}
	me, err := windows.GetCurrentProcessToken().GetTokenUser()
	return err == nil && me.User.Sid.Equals(them.User.Sid)
}

// ── Browsers: the registry says where the manifest is ──

// Every browser made from Chromium reads Chrome's key; Edge and Chromium look at their own first.
var registryKeys = []struct {
	path string
	kind kind
}{
	{`Software\Google\Chrome\NativeMessagingHosts`, chromeKind},
	{`Software\Chromium\NativeMessagingHosts`, chromeKind},
	{`Software\Microsoft\Edge\NativeMessagingHosts`, chromeKind},
	{`Software\Mozilla\NativeMessagingHosts`, firefoxKind},
}

func manifestPath(k kind) string {
	if k == firefoxKind {
		return filepath.Join(home(), "hosts", "firefox.json")
	}
	return filepath.Join(home(), "hosts", "chrome.json")
}

func browsersHere() (names []string) {
	local, roaming := localData(), os.Getenv("APPDATA")
	for _, b := range [][2]string{
		{"Chrome", filepath.Join(local, `Google\Chrome`)},
		{"Chrome Beta", filepath.Join(local, `Google\Chrome Beta`)},
		{"Chrome Dev", filepath.Join(local, `Google\Chrome Dev`)},
		{"Chrome Canary", filepath.Join(local, `Google\Chrome SxS`)},
		{"Chrome for Testing", filepath.Join(local, `Google\Chrome for Testing`)},
		{"Chromium", filepath.Join(local, "Chromium")},
		{"Edge", filepath.Join(local, `Microsoft\Edge`)},
		{"Brave", filepath.Join(local, `BraveSoftware\Brave-Browser`)},
		{"Vivaldi", filepath.Join(local, "Vivaldi")},
		{"Opera", filepath.Join(roaming, `Opera Software\Opera Stable`)},
		{"Firefox", filepath.Join(roaming, `Mozilla\Firefox`)},
	} {
		if exists(b[1]) {
			names = append(names, b[0])
		}
	}
	return names
}

func register(ids, folders []string) ([]string, error) {
	if len(folders) > 0 {
		return nil, fail("--folder isn’t for Windows, where browsers look in the registry.")
	}
	here := browsersHere()
	if len(here) == 0 {
		return nil, nil
	}
	for _, r := range registryKeys {
		if err := writeManifest(manifestPath(r.kind), r.kind, ids); err != nil {
			return nil, err
		}
		key, _, err := registry.CreateKey(registry.CURRENT_USER, r.path+`\`+hostName, registry.SET_VALUE)
		if err != nil {
			return nil, err
		}
		err = key.SetStringValue("", manifestPath(r.kind))
		key.Close()
		if err != nil {
			return nil, err
		}
	}
	return here, nil
}

func unregister() []string {
	found := false
	for _, r := range registryKeys {
		found = registry.DeleteKey(registry.CURRENT_USER, r.path+`\`+hostName) == nil || found
		_ = os.Remove(manifestPath(r.kind))
	}
	_ = os.Remove(filepath.Dir(manifestPath(chromeKind)))
	if !found {
		return nil
	}
	return browsersHere()
}

// Deletes the programs moved aside earlier, those that have ended since.
func clearAside() {
	for _, pattern := range []string{programPath() + ".*.old", filepath.Join(os.TempDir(), "tuffagent.*.old")} {
		old, _ := filepath.Glob(pattern)
		for _, f := range old {
			_ = os.Remove(f)
		}
	}
}

// Windows doesn't let a running program be replaced or deleted, only renamed. It goes with the
// temporary files, or next to the new one until the next time.
func moveAside() {
	clearAside()
	if !exists(programPath()) || os.Remove(programPath()) == nil {
		return
	}
	if os.Rename(programPath(), filepath.Join(os.TempDir(), fmt.Sprintf("tuffagent.%d.old", os.Getpid()))) != nil {
		_ = os.Rename(programPath(), fmt.Sprintf("%s.%d.old", programPath(), os.Getpid()))
	}
}

// ── Raycast ──

const raycastKind = ".ps1"

// It comes from the Store or an installer, each with a place of its own, so this isn't a guess worth making.
func raycastHere() bool { return true }

// ── 1Password's library ──

func libraryPaths() (all []string) {
	const file = "op_sdk_ipc_client.dll"
	all = append(all, filepath.Join(localData(), "1Password", file), filepath.Join(localData(), `1Password\app\8`, file))
	for _, name := range []string{"ProgramFiles", "ProgramW6432", "ProgramFiles(x86)"} {
		if set := os.Getenv(name); filepath.IsAbs(set) {
			all = append(all, filepath.Join(set, `1Password\app\8`, file))
		}
	}
	return all
}

func accountStores() []string {
	const file = "1password.sqlite"
	return []string{filepath.Join(localData(), "1Password", "data", file), filepath.Join(localData(), "1Password", file)}
}

// Part of Windows 10 and later.
var sqliteLibraries = []string{"winsqlite3.dll"}

const notOnePasswords = "The 1Password app here isn’t signed by 1Password, so it wasn’t used."

// Whether it is signed by 1Password (AgileBits), with a certificate Windows trusts.
func isOnePasswords(path string) bool {
	who, err := signer(path)
	return err == nil && slices.Contains([]string{"agilebits", "agilebits inc", "agilebits inc."}, strings.ToLower(who))
}

var (
	wintrust      = windows.NewLazySystemDLL("wintrust.dll")
	providerData  = wintrust.NewProc("WTHelperProvDataFromStateData")
	chainSigner   = wintrust.NewProc("WTHelperGetProvSignerFromChain")
	chainCert     = wintrust.NewProc("WTHelperGetProvCertFromChain")
	genericVerify = windows.WINTRUST_ACTION_GENERIC_VERIFY_V2
)

// The organization that signed a file, once Windows has verified the signature.
func signer(path string) (string, error) {
	name, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return "", err
	}
	file := windows.WinTrustFileInfo{FilePath: name}
	file.Size = uint32(unsafe.Sizeof(file))
	data := windows.WinTrustData{
		UIChoice: windows.WTD_UI_NONE, RevocationChecks: windows.WTD_REVOKE_NONE, UnionChoice: windows.WTD_CHOICE_FILE,
		FileOrCatalogOrBlobOrSgnrOrCert: unsafe.Pointer(&file), StateAction: windows.WTD_STATEACTION_VERIFY,
	}
	data.Size = uint32(unsafe.Sizeof(data))
	err = windows.WinVerifyTrustEx(windows.InvalidHWND, &genericVerify, &data)
	defer func() {
		data.StateAction = windows.WTD_STATEACTION_CLOSE
		_ = windows.WinVerifyTrustEx(windows.InvalidHWND, &genericVerify, &data)
	}()
	if err != nil {
		return "", err
	}
	// The certificate from the very chain that was just verified.
	unknown := fail("Couldn’t read who signed %s.", path)
	provider, _, _ := providerData.Call(uintptr(data.StateData))
	if provider == 0 {
		return "", unknown
	}
	first, _, _ := chainSigner.Call(provider, 0, 0, 0)
	if first == 0 {
		return "", unknown
	}
	entry, _, _ := chainCert.Call(first, 0)
	if entry == 0 {
		return "", unknown
	}
	// The start of a CRYPT_PROVIDER_CERT, which Windows owns.
	cert := (*struct {
		size    uint32
		context *windows.CertContext
	})(*(*unsafe.Pointer)(unsafe.Pointer(&entry))).context
	if cert == nil {
		return "", unknown
	}
	parsed, err := x509.ParseCertificate(slices.Clone(unsafe.Slice(cert.EncodedCert, cert.Length)))
	if err != nil {
		return "", err
	}
	if len(parsed.Subject.Organization) != 1 {
		return "", unknown
	}
	return parsed.Subject.Organization[0], nil
}

// What it needs is looked for among Windows' own files only, not beside it.
func openLibrary(path string) (uintptr, error) {
	library, err := windows.LoadLibraryEx(path, 0, windows.LOAD_LIBRARY_SEARCH_SYSTEM32)
	return uintptr(library), err
}
func librarySymbol(library uintptr, name string) (uintptr, error) {
	return windows.GetProcAddress(windows.Handle(library), name)
}

// Where people's command-line tools are, for a program a browser started.
func toolFolders() (all []string) {
	for name, folder := range map[string]string{"ProgramFiles": "nodejs", "APPDATA": "npm", "ProgramData": `chocolatey\bin`, "USERPROFILE": `scoop\shims`, "LOCALAPPDATA": `Microsoft\WinGet\Links`} {
		if set := os.Getenv(name); filepath.IsAbs(set) {
			all = append(all, filepath.Join(set, folder))
		}
	}
	return all
}

func findTool(name string) string {
	if path, err := exec.LookPath(name); err == nil && filepath.IsAbs(path) {
		return path
	}
	for _, f := range toolFolders() {
		if path := filepath.Join(f, name); exists(path) {
			return path
		}
	}
	return ""
}

// How to start Bitwarden's command-line tool; nil when it isn't here. Never npm's bw.cmd: a
// script like that is run by Command Prompt, and a page's address could carry a command to it.
func findBitwarden() []string {
	if program := findTool("bw.exe"); program != "" {
		return []string{program}
	}
	node := findTool("node.exe")
	script := filepath.Join(os.Getenv("APPDATA"), `npm\node_modules\@bitwarden\cli\build\bw.js`)
	if node == "" || !filepath.IsAbs(script) || !exists(script) {
		return nil
	}
	return []string{node, script}
}
