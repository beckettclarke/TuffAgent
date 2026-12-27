#!/bin/bash

# @raycast.schemaVersion 1
# @raycast.title Stop Browser Tasks
# @raycast.mode compact
# @raycast.packageName TuffAgent
# @raycast.icon icon.png
# @raycast.description Stop every task you started from Raycast

# Written by the TuffAgent companion, which replaces it when it is updated.
exec "$(cd "$(dirname "$0")/.." && pwd)/bin/tuffagent" stop all --as Raycast 2>&1
