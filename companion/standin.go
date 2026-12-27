//go:build standin

package main

import "os"

func init() {
	standInLibrary = func() string { return os.Getenv("TUFFAGENT_FAKE_1PASSWORD") }
	standInAccounts = func() string { return os.Getenv("TUFFAGENT_FAKE_ACCOUNTS") }
}
