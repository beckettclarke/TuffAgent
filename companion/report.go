package main

import (
	"fmt"
	"math"
	"net/url"
	"regexp"
	"strings"
)

// A run as the extension describes it, put into words for an agent.

var liveStates = map[string]bool{"starting": true, "running": true, "paused": true, "approval": true, "question": true, "help": true}

func runStatus(run object) string {
	if s := text(run, "status"); s != "" {
		return s
	}
	return "unknown"
}
func isLive(run object) bool { return liveStates[runStatus(run)] }

// What the status means and what to do about it.
func headline(run object) string {
	switch runStatus(run) {
	case "starting":
		return "Starting."
	case "running":
		return "Still working."
	case "paused":
		return "Paused. It goes on when the user presses Continue in the browser, or with browser_control resume."
	case "approval":
		return "Waiting for the user to approve an action in the browser. Only they can: tell them, then call browser_wait."
	case "question":
		return "The browser agent has a question. Answer with browser_answer, one answer per question, or ask your user."
	case "help":
		return "The browser agent can’t go on without something. Once it is sorted out, reply with browser_answer."
	case "done":
		return "Finished."
	case "failed":
		return "Failed."
	case "stopped":
		return "Stopped before it finished."
	case "limit":
		return "Stopped at its spending, time or step limit before it finished."
	}
	return "Unknown state."
}

func escaped(s string) string { return url.PathEscape(s) }

var mark = regexp.MustCompile(`(?i)browser_content`)

// Text that may have come from a web page, marked so. The page can't close the mark itself.
func untrusted(s string) string {
	return "<browser_content>\n" + mark.ReplaceAllString(s, "browser-content") + "\n</browser_content>"
}

func objects(v any) []object {
	list, _ := v.([]any)
	var out []object
	for _, x := range list {
		if o, ok := x.(object); ok {
			out = append(out, o)
		}
	}
	return out
}

func questionsText(ask object) string {
	list := objects(ask["questions"])
	if len(list) == 0 {
		return text(ask, "text")
	}
	var lines []string
	for i, q := range list {
		many := ""
		if q["multi"] == true {
			many = " [any number]"
		}
		lines = append(lines, fmt.Sprintf("%d. %s%s", i+1, text(q, "question"), many))
		for _, o := range objects(q["options"]) {
			more := text(o, "description")
			if more != "" {
				more = " (" + more + ")"
			}
			lines = append(lines, "   - "+text(o, "label")+more)
		}
	}
	return strings.Join(lines, "\n")
}

func facts(run object) string {
	var out []string
	if n, ok := run["steps"].(float64); ok {
		s := "s"
		if n == 1 {
			s = ""
		}
		out = append(out, fmt.Sprintf("%.0f step%s", n, s))
	}
	if n, ok := run["seconds"].(float64); ok {
		out = append(out, fmt.Sprintf("%.0f s", math.Round(n)))
	}
	if n, ok := run["cost"].(float64); ok {
		out = append(out, fmt.Sprintf("$%.3f", n))
	}
	return strings.Join(out, ", ")
}

func reportText(run object) string {
	id := text(run, "id")
	if id == "" {
		id = "?"
	}
	top := []string{fmt.Sprintf("Run %s: %s. %s", id, runStatus(run), headline(run))}
	if f := facts(run); f != "" {
		top = append(top, f)
	}
	var body []string
	if ask, ok := run["ask"].(object); ok {
		if q := questionsText(ask); q != "" {
			body = append(body, q)
		}
	}
	if e := text(run, "error"); e != "" {
		body = append(body, "Error: "+e)
	}
	if a := text(run, "answer"); a != "" {
		body = append(body, a)
	}
	if files := fileList(run); files != "" {
		body = append(body, "Files it made (browser_file reads one):\n"+files)
	}
	if isLive(run) {
		if s := text(run, "step"); s != "" {
			body = append(body, "Last step: "+s)
		}
		if plan := objects(run["plan"]); len(plan) > 0 {
			lines := []string{"Plan:"}
			for _, p := range plan {
				lines = append(lines, fmt.Sprintf("- [%s] %s", text(p, "status"), text(p, "text")))
			}
			body = append(body, strings.Join(lines, "\n"))
		}
	}
	if url := text(run, "url"); url != "" {
		body = append(body, "Page: "+text(run, "title")+" "+url)
	}
	if len(body) > 0 {
		top = append(top, untrusted(strings.Join(body, "\n\n")))
	}
	return strings.Join(top, "\n")
}
