#!/bin/bash

# @raycast.schemaVersion 1
# @raycast.title Run Browser Task
# @raycast.mode fullOutput
# @raycast.packageName TuffAgent
# @raycast.icon icon.png
# @raycast.description Give TuffAgent something to do in your browser, and see its answer here
# @raycast.argument1 { "type": "text", "placeholder": "What to do" }
# @raycast.argument2 { "type": "text", "placeholder": "Page to start on", "optional": true }

# Written by the TuffAgent companion, which replaces it when it is updated.
program="$(cd "$(dirname "$0")/.." && pwd)/bin/tuffagent"
page="$2"
case "$page" in "" | *://*) ;; *) page="https://$page" ;; esac
exec "$program" run --as Raycast --stay ${page:+--url "$page"} -- "$1" 2>&1
