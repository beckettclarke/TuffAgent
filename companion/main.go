// tuffagent lets other agents on this computer use TuffAgent in your browser, and lets
// TuffAgent sign in with 1Password or Bitwarden. Optional. One program for macOS, Windows and Linux: what
// differs between them is in the files that end in their names.
package main

import (
	"fmt"
	"os"
	"os/signal"
	"syscall"
)

func main() {
	// A browser or agent that went away is an error to handle, not a reason to be killed.
	signal.Ignore(syscall.SIGPIPE)
	if startedByBrowser(os.Args) {
		if err := runHost(os.Stdin, os.Stdout, beatEvery); err != nil {
			note(err.Error())
			os.Exit(1)
		}
		return
	}
	if len(os.Args) < 2 {
		fmt.Print(help)
		return
	}
	a, err := parseArguments(os.Args[2:])
	code := 0
	if err == nil {
		code, err = command(os.Args[1], a)
	}
	if err != nil {
		note(err.Error())
		os.Exit(1)
	}
	os.Exit(code)
}
