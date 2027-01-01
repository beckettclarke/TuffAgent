//go:build standin

package main

import (
	"encoding/json"
	"os"
)

func init() {
	// Never the real ones: the newest companion isn't this build.
	updatesFrom = os.Getenv("TUFFAGENT_UPDATES")
	standInLibrary = func() string { return os.Getenv("TUFFAGENT_FAKE_1PASSWORD") }
	standInBitwarden = func() (command []string) {
		_ = json.Unmarshal([]byte(os.Getenv("TUFFAGENT_FAKE_BITWARDEN")), &command)
		return command
	}
	standInAccounts = func() string { return os.Getenv("TUFFAGENT_FAKE_ACCOUNTS") }
}
