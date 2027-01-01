package main

import (
	"encoding/json"
	"errors"
	"net"
	"net/url"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unsafe"

	"github.com/ebitengine/purego"
	"golang.org/x/net/idna"
)

// Reads logins from the 1Password app, for the extension's sign_in tool. It talks to the app
// as 1Password's own SDKs do (github.com/1Password/onepassword-sdk-go, v0.5.0, MIT): JSON
// through a library inside the app. 1Password asks the user, with their fingerprint or
// password, and lets go after ten minutes unused or when it is locked.
//
// What a login may be used for is decided here: a value leaves only for an item the
// extension was offered, on a page that matches a website saved in it, and only the kinds
// of value asked for.
type onePassword struct {
	account string
	send    func([]byte) ([]byte, error)
	client  *uint64
	// When it was last asked something: it lets go after ten minutes without.
	used time.Time
	list []login
	// Cards and identities, read along with the logins.
	saved   []login
	listed  time.Time
	offered map[string]bool
	// The vaults the user lets TuffAgent use; nil for all of them.
	only []string
}

// How many logins of one site are read. Each one's username is a question of its own to the app.
const maxLogins = 100

type website struct{ url, behavior string }

type login struct {
	vault, id, title string
	websites         []website
	// 1Password's word for what it is.
	category string
}

func (l login) key() string { return l.vault + "/" + l.id }

func newOnePassword(account string, send func([]byte) ([]byte, error)) *onePassword {
	return &onePassword{account: account, send: send, offered: map[string]bool{}}
}

// ── What the extension asks ──

// How many vaults it can see: that everything works.
func (o *onePassword) check() (object, error) {
	all, err := o.vaults()
	names := []object{}
	for _, v := range all {
		names = append(names, object{"id": text(v, "id"), "name": text(v, "title")})
	}
	return object{"vaults": len(all), "names": names}, err
}

// Keeps to these vaults from now on: the others aren't so much as listed.
func (o *onePassword) keepTo(vaults []string) {
	if (vaults == nil) != (o.only == nil) || !slices.Equal(vaults, o.only) {
		o.only, o.list = vaults, nil
	}
}

// The logins saved for the page: `urls` is its address and, for a form in a frame, the frame's too.
func (o *onePassword) find(urls []string) (object, error) {
	if !safePages(urls) {
		return nil, fail("Logins are only filled in on https pages.")
	}
	all, err := o.items()
	if err != nil {
		return nil, err
	}
	fitting := []login{}
	for _, item := range all {
		if item.fits(urls) {
			fitting = append(fitting, item)
		}
	}
	// Those saved for this very host first: a company's domain can hold a login for every part of it.
	slices.SortStableFunc(fitting, func(a, b login) int { return a.distance(urls) - b.distance(urls) })
	found := []object{}
	for _, item := range fitting[:min(len(fitting), maxLogins)] {
		// The list has no usernames, and the user needs them to choose.
		fields, err := o.fields(item)
		if err != nil {
			return nil, err
		}
		o.offered[item.key()] = true
		found = append(found, object{"id": item.key(), "title": item.title, "username": fieldValue(fields, "username")})
	}
	return object{"logins": found}, nil
}

// The values asked for (`username`, `password`, `code`), as many as the item has.
func (o *onePassword) get(key string, urls, want []string) (object, error) {
	all, err := o.items()
	if err != nil {
		return nil, err
	}
	i := slices.IndexFunc(all, func(l login) bool { return l.key() == key })
	if !o.offered[key] || i < 0 {
		return nil, fail("That login wasn’t offered for this page.")
	}
	if !safePages(urls) || !all[i].fits(urls) {
		return nil, failAs("elsewhere", "That login isn’t saved for this address.")
	}
	fields, err := o.fields(all[i])
	if err != nil {
		return nil, err
	}
	out := object{}
	for _, kind := range []string{"username", "password", "code"} {
		if slices.Contains(want, kind) {
			if v := fieldValue(fields, kind); v != "" {
				out[kind] = v
			}
		}
	}
	return out, nil
}

// ── Which pages an item is for ──

// A page's or website's parts that matter; ok is false when it has no host.
func hostOf(address string) (scheme, host, port string, ok bool) {
	u, err := url.Parse(address)
	if err != nil {
		return "", "", "", false
	}
	host = strings.TrimSuffix(strings.ToLower(u.Hostname()), ".")
	// Browsers give a name with other letters in it as xn--…; it may be saved as it is read.
	if strings.ContainsFunc(host, func(r rune) bool { return r > 127 }) {
		if host, err = idna.Lookup.ToASCII(host); err != nil {
			return "", "", "", false
		}
	}
	if port = u.Port(); port == "" {
		if port = "443"; u.Scheme == "http" {
			port = "80"
		}
	}
	return u.Scheme, host, port, host != ""
}

// This very machine, by any of its names.
func local(host string) bool {
	ip := net.ParseIP(host)
	return host == "localhost" || strings.HasSuffix(host, ".localhost") || (ip != nil && ip.IsLoopback())
}

func hasPort(address string) bool {
	u, err := url.Parse(address)
	return err == nil && u.Port() != ""
}

// https, or this very machine.
func safePages(urls []string) bool {
	for _, u := range urls {
		scheme, host, _, ok := hostOf(u)
		if !ok || !(scheme == "https" || (scheme == "http" && slices.Contains([]string{"localhost", "127.0.0.1", "::1"}, host))) {
			return false
		}
	}
	return len(urls) > 0
}

func (l login) fits(urls []string) bool {
	for _, u := range urls {
		if !matches(l.websites, u) {
			return false
		}
	}
	return len(urls) > 0
}

// 0 for a login saved for the form's own host, 1 for one it fits otherwise.
func (l login) distance(urls []string) int {
	_, at, _, _ := hostOf(urls[len(urls)-1])
	for _, w := range l.websites {
		saved := strings.TrimSpace(w.url)
		if !strings.Contains(saved, "://") {
			saved = "https://" + saved
		}
		if _, home, _, ok := hostOf(saved); ok && strings.TrimPrefix(home, "www.") == strings.TrimPrefix(at, "www.") {
			return 0
		}
	}
	return 1
}

// Whether a page is on one of an item's websites, by the rule set for that website. Never
// sideways: a login for accounts.example.com isn't for shop.example.com, since without a
// list of shared domains the two can't be told from two people's sites on one host.
func matches(websites []website, page string) bool {
	_, at, atPort, ok := hostOf(page)
	if !ok {
		return false
	}
	for _, w := range websites {
		if w.behavior == "Never" {
			continue
		}
		saved := strings.TrimSpace(w.url)
		if !strings.Contains(saved, "://") {
			saved = "https://" + saved
		}
		scheme, home, port, ok := hostOf(saved)
		// An app's or a server's address (android://, ssh://) says nothing about a web page.
		if !ok || (scheme != "https" && scheme != "http") {
			continue
		}
		if w.behavior == "ExactDomain" {
			if at == home && atPort == port {
				return true
			}
			continue
		}
		// Bitwarden's rules for a path, kept to the host as well: a prefix alone can run on into another name.
		if w.behavior == "StartsWith" || w.behavior == "Exact" {
			if at == home && atPort == port && (page == saved || w.behavior == "StartsWith" && strings.HasPrefix(page, saved)) {
				return true
			}
			continue
		}
		// On this machine each port is another program, unless none was saved.
		if local(home) && atPort != port && hasPort(saved) {
			continue
		}
		base := strings.TrimPrefix(home, "www.")
		if at == home || at == base {
			return true
		}
		// A name with no dot, or an address in numbers, has no subdomains.
		dot := strings.LastIndex(base, ".")
		if _, err := strconv.Atoi(base[dot+1:]); dot >= 0 && err != nil && strings.HasSuffix(at, "."+base) {
			return true
		}
	}
	return false
}

// ── Items ──

var errOdd = fail("1Password answered in a way this companion doesn’t know. Update the companion.")

func (o *onePassword) objects(name string, parameters object) ([]object, error) {
	reply, err := o.invoke(name, parameters)
	if err != nil {
		return nil, err
	}
	var out []object
	if json.Unmarshal(reply, &out) != nil {
		return nil, errOdd
	}
	return out, nil
}

func (o *onePassword) vaults() (out []object, err error) {
	all, err := o.objects("VaultsList", object{"params": nil})
	for _, v := range all {
		if text(v, "id") != "" {
			out = append(out, v)
		}
	}
	return out, err
}

// The logins' names and websites, no secrets; kept for a minute, as a sign-in asks several times.
func (o *onePassword) items() ([]login, error) {
	if o.list != nil && time.Since(o.listed) < time.Minute {
		return o.list, nil
	}
	vaults, err := o.vaults()
	if err != nil {
		return nil, err
	}
	out, saved := []login{}, []login{}
	for _, v := range vaults {
		vault := text(v, "id")
		if o.only != nil && !slices.Contains(o.only, vault) {
			continue
		}
		all, err := o.objects("ItemsList", object{"vault_id": vault, "filters": []any{}})
		if err != nil {
			return nil, err
		}
		for _, item := range all {
			l := login{vault: vault, id: text(item, "id"), title: text(item, "title"), category: text(item, "category")}
			if text(item, "state") == "archived" || l.id == "" {
				continue
			}
			if l.category == "CreditCard" || l.category == "Identity" {
				saved = append(saved, l)
			}
			if l.category != "Login" {
				continue
			}
			if l.title == "" {
				l.title = "Login"
			}
			for _, site := range objects(item["websites"]) {
				if u := text(site, "url"); u != "" {
					l.websites = append(l.websites, website{u, text(site, "autofillBehavior")})
				}
			}
			out = append(out, l)
		}
	}
	o.list, o.saved, o.listed = out, saved, time.Now()
	return out, nil
}

func (o *onePassword) fields(l login) ([]object, error) {
	reply, err := o.invoke("ItemsGet", object{"vault_id": l.vault, "item_id": l.id})
	if err != nil {
		return nil, err
	}
	whole := decode(reply)
	if whole == nil {
		return nil, errOdd
	}
	return objects(whole["fields"]), nil
}

func fieldValue(fields []object, kind string) string {
	if kind == "code" {
		for _, f := range fields {
			if text(f, "fieldType") == "Totp" {
				details, _ := f["details"].(object)
				content, _ := details["content"].(object)
				return text(content, "code")
			}
		}
		return ""
	}
	// The built-in fields first; ones the user added are in a section and have ids of their own.
	for _, inSection := range []bool{false, true} {
		for _, f := range fields {
			if text(f, "id") == kind && (inSection || f["sectionId"] == nil) {
				if v := text(f, "value"); v != "" {
					return v
				}
			}
		}
	}
	// A login typed in by hand or brought from elsewhere can have it in a field of the user's
	// own, with an id that says nothing: its name does. An email address is the last guess.
	for _, sure := range []bool{true, false} {
		for _, f := range fields {
			v := strings.TrimSpace(text(f, "value"))
			if v == "" || text(f, "fieldType") == "Totp" {
				continue
			}
			named := slices.Contains(fieldNames[kind], strings.ToLower(strings.Trim(text(f, "title"), " :*")))
			hidden := text(f, "fieldType") == "Concealed"
			if kind == "password" && sure && named && hidden {
				return text(f, "value")
			}
			if kind == "username" && !hidden && (sure && named || !sure && text(f, "fieldType") == "Email") {
				return v
			}
		}
	}
	return ""
}

var fieldNames = map[string][]string{
	"username": {"username", "user name", "user", "user id", "userid", "login", "login name", "login id", "sign-in", "email", "e-mail", "email address", "e-mail address", "account", "account name", "member id", "customer number", "phone", "phone number",
		"benutzername", "utilisateur", "nom d’utilisateur", "nom d'utilisateur", "identifiant", "usuario", "utente", "nome utente", "gebruikersnaam", "courriel", "correo"},
	"password": {"password", "passcode", "pass", "pwd", "passwort", "kennwort", "mot de passe", "contraseña", "wachtwoord", "senha"},
}

// ── The app ──

func (o *onePassword) connect() error {
	// sdkVersion and programmingLanguage name the protocol spoken; integrationName is who we are.
	config, err := encode(object{
		"serviceAccountToken": "", "programmingLanguage": "Go", "sdkVersion": "0050001",
		"integrationName": "TuffAgent", "integrationVersion": version,
		"requestLibraryName": "net/http", "requestLibraryVersion": runtime.Version(), "os": runtime.GOOS, "osVersion": "0.0.0",
		"architecture": runtime.GOARCH, "account_name": o.account,
	})
	if err != nil {
		return err
	}
	reply, err := o.ask("init_client", config)
	if err != nil {
		return err
	}
	id, err := strconv.ParseUint(strings.TrimSpace(string(reply)), 10, 64)
	if err != nil {
		return errOdd
	}
	o.client = &id
	return nil
}

func (o *onePassword) invoke(name string, parameters object) ([]byte, error) {
	once := func() ([]byte, error) {
		if o.client == nil {
			if err := o.connect(); err != nil {
				return nil, err
			}
		}
		call, err := encode(object{"invocation": object{"clientId": *o.client, "parameters": object{"name": name, "parameters": parameters}}})
		if err != nil {
			return nil, err
		}
		return o.ask("invoke", call)
	}
	reply, err := once()
	if err != nil && codeOf(err) == "DesktopSessionExpired" {
		// Ten minutes unused, or locked since: 1Password asks the user again.
		o.client = nil
		return once()
	}
	return reply, err
}

// Keeps the user's yes from running out. Never asks for a new one: once 1Password has let go, it stays so until a login is needed.
func (o *onePassword) touch() {
	call, err := encode(object{"invocation": object{"clientId": *o.client, "parameters": object{"name": "VaultsList", "parameters": object{"params": nil}}}})
	if err == nil {
		_, err = o.ask("invoke", call)
	}
	if err != nil {
		o.client = nil
	}
}

func (o *onePassword) ask(kind string, payload []byte) ([]byte, error) {
	o.used = time.Now()
	request, err := encode(object{"kind": kind, "account_name": o.account, "payload": payload})
	if err != nil {
		return nil, err
	}
	reply, err := o.send(request)
	if err != nil {
		return nil, err
	}
	// Bytes, which the app writes as a list of numbers and the SDKs as base64. This reads both.
	var envelope struct {
		Success *bool  `json:"success"`
		Payload []byte `json:"payload"`
	}
	if json.Unmarshal(reply, &envelope) != nil || envelope.Success == nil {
		return nil, errOdd
	}
	if *envelope.Success {
		return envelope.Payload, nil
	}
	e := decode(envelope.Payload)
	message, code := text(e, "message"), text(e, "name")
	if message == "" {
		message = strings.ToValidUTF8(string(envelope.Payload[:min(300, len(envelope.Payload))]), "")
	}
	if code == "" {
		code = "failed"
	}
	return nil, failAs(code, "1Password: %s", message)
}

// The library in the 1Password app, checked to be 1Password's before it is loaded.
type opLibrary struct {
	sendMessage  func(message *byte, length uintptr, out **byte, outLength, outCapacity *uintptr) int32
	freeResponse func(buffer *byte, length, capacity uintptr)
}

// The checks' stand-in for the app (scripts/fake-1password.c), set only in a build made for
// them (-tags standin).
var standInLibrary = func() string { return "" }

// Whether the app is on this computer.
func onePasswordHere() bool {
	return standInLibrary() != "" || slices.ContainsFunc(libraryPaths(), exists)
}

func loadOnePassword() (*opLibrary, error) {
	path := standInLibrary()
	if path == "" {
		all := libraryPaths()
		i := slices.IndexFunc(all, exists)
		if i < 0 {
			return nil, fail("The 1Password app isn’t installed on this computer.")
		}
		if path = all[i]; !isOnePasswords(path) {
			return nil, fail(notOnePasswords)
		}
	}
	library, err := openLibrary(path)
	if err != nil {
		return nil, fail("Couldn’t open the 1Password app’s library: %v", err)
	}
	send, err1 := librarySymbol(library, "op_sdk_ipc_send_message")
	free, err2 := librarySymbol(library, "op_sdk_ipc_free_response")
	if errors.Join(err1, err2) != nil {
		return nil, fail("This version of the 1Password app doesn’t take connections. Update 1Password.")
	}
	l := &opLibrary{}
	purego.RegisterFunc(&l.sendMessage, send)
	purego.RegisterFunc(&l.freeResponse, free)
	return l, nil
}

// The library numbers these differently on a Mac: not taking connections, and hung up.
func isOff(code int32, system string) bool {
	if system == "darwin" {
		return code == -3 || code == -7
	}
	return code == -2 || code == -5
}

func (l *opLibrary) send(message []byte) ([]byte, error) {
	var out *byte
	var length, capacity uintptr
	code := l.sendMessage(&message[0], uintptr(len(message)), &out, &length, &capacity)
	if isOff(code, runtime.GOOS) {
		return nil, failAs("off", "1Password isn’t taking connections. Open it, and turn on Settings › Developer › Integrate with 1Password SDKs.")
	}
	if code != 0 {
		return nil, fail("1Password didn’t answer (code %d).", code)
	}
	if out == nil {
		return nil, fail("1Password sent nothing back.")
	}
	defer l.freeResponse(out, length, capacity)
	return slices.Clone(unsafe.Slice(out, length)), nil
}

// The extension's questions about logins, one at a time: { id, method, account, … }.
// They come over the browser's own pipe. Agents on the socket have no way to ask them.
type logins struct {
	turn    sync.Mutex
	library *opLibrary
	app     *onePassword
	// The user wants 1Password to stay connected.
	keep bool
}

// How long it may go unused, of the ten minutes 1Password gives.
const touchAfter = 7 * time.Minute

func (l *logins) stay(over <-chan struct{}, every, after time.Duration) {
	ticks := time.NewTicker(every)
	defer ticks.Stop()
	for {
		select {
		case <-over:
			return
		case <-ticks.C:
			// Busy, it is being used.
			if l.turn.TryLock() {
				if l.keep && l.app != nil && l.app.client != nil && time.Since(l.app.used) >= after {
					l.app.touch()
				}
				l.turn.Unlock()
			}
		}
	}
}

func (l *logins) answer(m object) object {
	l.turn.Lock()
	defer l.turn.Unlock()
	result, err := l.do(m)
	if err != nil {
		return object{"error": object{"code": codeOf(err), "message": err.Error()}}
	}
	return object{"result": result}
}

func stringsIn(v any) (out []string) {
	list, _ := v.([]any)
	for _, x := range list {
		// Anything else in it stays as something no page and no kind matches.
		s, _ := x.(string)
		out = append(out, s)
	}
	return out
}

func (l *logins) do(m object) (object, error) {
	if text(m, "method") == "accounts" {
		all, err := onePasswordAccounts()
		return object{"accounts": all}, err
	}
	l.keep = m["keep"] == true
	if text(m, "method") == "keep" {
		return object{}, nil
	}
	account := strings.TrimSpace(text(m, "account"))
	if account == "" {
		return nil, fail("Say which 1Password account to use.")
	}
	if l.app == nil || l.app.account != account {
		if l.library == nil {
			library, err := loadOnePassword()
			if err != nil {
				return nil, err
			}
			l.library = library
		}
		l.app = newOnePassword(account, l.library.send)
	}
	var only []string
	if m["vaults"] != nil {
		// Whatever it is, it isn't leave to use them all.
		only = append([]string{}, stringsIn(m["vaults"])...)
	}
	l.app.keepTo(only)
	urls := stringsIn(m["urls"])
	switch text(m, "method") {
	case "check":
		return l.app.check()
	case "find":
		return l.app.find(urls)
	case "get":
		return l.app.get(text(m, "login"), urls, stringsIn(m["want"]))
	case "saved":
		return l.app.cards(urls)
	case "details":
		return l.app.details(text(m, "login"), urls)
	}
	return nil, fail("The companion doesn’t know that. Update it.")
}
