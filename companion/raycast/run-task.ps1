# @raycast.schemaVersion 1
# @raycast.title Run Browser Task
# @raycast.mode fullOutput
# @raycast.packageName TuffAgent
# @raycast.platform windows
# @raycast.icon icon.png
# @raycast.description Give TuffAgent something to do in your browser, and see its answer here
# @raycast.argument1 { "type": "text", "placeholder": "What to do" }
# @raycast.argument2 { "type": "text", "placeholder": "Page to start on", "optional": true }

# Written by the TuffAgent companion, which replaces it when it is updated.
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$program = Join-Path $PSScriptRoot '..\bin\tuffagent.exe'
# Passed as a variable: older PowerShells lose the quotes in what they pass to a program.
$env:TUFFAGENT_TASK = $args[0]
$options = @('run', '--as', 'Raycast', '--stay')
if ($args[1]) {
  $page = $args[1]
  if ($page -notmatch '://') { $page = "https://$page" }
  $options += '--url', $page
}
& $program @options
exit $LASTEXITCODE
