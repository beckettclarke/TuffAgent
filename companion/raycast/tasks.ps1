# @raycast.schemaVersion 1
# @raycast.title Show Browser Tasks
# @raycast.mode fullOutput
# @raycast.packageName TuffAgent
# @raycast.platform windows
# @raycast.icon icon.png
# @raycast.description The tasks you started from Raycast, and how they are doing

# Written by the TuffAgent companion, which replaces it when it is updated.
[Console]::OutputEncoding = [Text.Encoding]::UTF8
& (Join-Path $PSScriptRoot '..\bin\tuffagent.exe') runs --as Raycast
exit $LASTEXITCODE
