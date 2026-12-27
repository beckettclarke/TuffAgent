# @raycast.schemaVersion 1
# @raycast.title Stop Browser Tasks
# @raycast.mode compact
# @raycast.packageName TuffAgent
# @raycast.platform windows
# @raycast.icon icon.png
# @raycast.description Stop every task you started from Raycast

# Written by the TuffAgent companion, which replaces it when it is updated.
[Console]::OutputEncoding = [Text.Encoding]::UTF8
& (Join-Path $PSScriptRoot '..\bin\tuffagent.exe') stop all --as Raycast
exit $LASTEXITCODE
