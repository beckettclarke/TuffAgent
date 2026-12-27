#!/bin/bash

# @raycast.schemaVersion 1
# @raycast.title Show Browser Tasks
# @raycast.mode fullOutput
# @raycast.packageName TuffAgent
# @raycast.icon icon.png
# @raycast.description The tasks you started from Raycast, and how they are doing

# Written by the TuffAgent companion, which replaces it when it is updated.
exec "$(cd "$(dirname "$0")/.." && pwd)/bin/tuffagent" runs --as Raycast 2>&1
