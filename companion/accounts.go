package main

import (
	"errors"
	"io/fs"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"

	"github.com/ebitengine/purego"
)

// The accounts signed in to the 1Password app, so that nobody has to type a name. 1Password has
// no way to ask for them, but its database lists them unencrypted. The same rows hold account
// keys, so the query takes out only an ID, names and an address, and nothing else is read.
//
// The database is read with the SQLite that comes with the system.
const accountsQuery = `SELECT account_uuid, json_extract(CAST(data AS TEXT), '$.team_name'),
	json_extract(CAST(data AS TEXT), '$.user_name'), json_extract(CAST(data AS TEXT), '$.sign_in_url')
	FROM accounts ORDER BY account_uuid`

var errNoAccountNames = fail("Couldn’t find your 1Password account’s name.")

// The checks' stand-in for that database, set only in a build made for them (-tags standin).
var standInAccounts = func() string { return "" }

// { id, name, address }: `id` is what 1Password takes as the account, `name` what its sidebar shows.
func onePasswordAccounts() ([]object, error) {
	stores := accountStores()
	if set := standInAccounts(); set != "" {
		stores = []string{set}
	}
	for _, path := range stores {
		// Opened once by ourselves: macOS asks the user here, and says no more clearly than SQLite does.
		f, err := os.Open(path)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if errors.Is(err, fs.ErrPermission) {
			return nil, failAs("denied", "The companion wasn’t allowed to see which account 1Password uses.")
		}
		if err != nil {
			return nil, errNoAccountNames
		}
		f.Close()
		return readAccounts(path)
	}
	return nil, failAs("none", "No account was found in the 1Password app. Open it and sign in.")
}

type sqlite struct {
	open     func(name string, db *uintptr, flags int32, vfs uintptr) int32
	close    func(db uintptr) int32
	patience func(db uintptr, ms int32) int32
	prepare  func(db uintptr, query string, length int32, statement *uintptr, rest uintptr) int32
	step     func(statement uintptr) int32
	column   func(statement uintptr, i int32) string
	finalize func(statement uintptr) int32
}

// Loaded once: each load would otherwise stay open until the program ends.
var sqliteLoaded struct {
	sync.Mutex
	it *sqlite
}

func loadSQLite() (*sqlite, error) {
	sqliteLoaded.Lock()
	defer sqliteLoaded.Unlock()
	if sqliteLoaded.it != nil {
		return sqliteLoaded.it, nil
	}
	for _, name := range sqliteLibraries {
		library, err := openLibrary(name)
		if err != nil {
			continue
		}
		s := &sqlite{}
		for symbol, to := range map[string]any{
			"sqlite3_open_v2": &s.open, "sqlite3_close": &s.close, "sqlite3_busy_timeout": &s.patience,
			"sqlite3_prepare_v2": &s.prepare, "sqlite3_step": &s.step, "sqlite3_column_text": &s.column, "sqlite3_finalize": &s.finalize,
		} {
			at, err := librarySymbol(library, symbol)
			if err != nil {
				return nil, err
			}
			purego.RegisterFunc(to, at)
		}
		sqliteLoaded.it = s
		return s, nil
	}
	return nil, errNoAccountNames
}

func readAccounts(path string) ([]object, error) {
	s, err := loadSQLite()
	if err != nil {
		return nil, errNoAccountNames
	}
	// Read as it stands if it can't be shared with 1Password.
	rows, ok := s.rows(path, "mode=ro", accountsQuery, 4)
	if !ok {
		if rows, ok = s.rows(path, "mode=ro&immutable=1", accountsQuery, 4); !ok {
			return nil, errNoAccountNames
		}
	}
	out := []object{}
	for _, r := range rows {
		_, address, _, _ := hostOf(r[3])
		name := r[0]
		for _, better := range []string{r[1], r[2], address} {
			if better = strings.TrimSpace(better); better != "" {
				name = better
				break
			}
		}
		if r[0] != "" {
			out = append(out, object{"id": r[0], "name": name, "address": address})
		}
	}
	slices.SortStableFunc(out, func(a, b object) int { return strings.Compare(text(a, "name"), text(b, "name")) })
	if len(out) == 0 {
		return nil, failAs("none", "No account was found in the 1Password app. Open it and sign in.")
	}
	return out, nil
}

func (s *sqlite) rows(path, how, query string, columns int) (rows [][]string, ok bool) {
	const readOnly, isURI, row, done = 0x1, 0x40, 100, 101
	slashed := filepath.ToSlash(path)
	if !strings.HasPrefix(slashed, "/") {
		slashed = "/" + slashed // C:/…
	}
	var db, statement uintptr
	opened := s.open((&url.URL{Scheme: "file", Path: slashed, RawQuery: how}).String(), &db, readOnly|isURI, 0)
	if db != 0 {
		defer s.close(db)
	}
	if opened != 0 {
		return nil, false
	}
	s.patience(db, 1000)
	if s.prepare(db, query, -1, &statement, 0) != 0 {
		return nil, false
	}
	defer s.finalize(statement)
	for {
		switch s.step(statement) {
		case row:
			one := make([]string, columns)
			for i := range one {
				one[i] = s.column(statement, int32(i))
			}
			rows = append(rows, one)
		case done:
			return rows, true
		default:
			return nil, false
		}
	}
}
