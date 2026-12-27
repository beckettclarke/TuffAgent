# Installs the TuffAgent companion on Windows: downloads the ready-made program, checks it, and
# has it set itself up in the browsers here. In the user's own account only.
#   powershell -c "& ([scriptblock]::Create((irm <address>/install.ps1))) <the extension's ID>"
# scripts/build-companion.mjs fills in the address and the checksums. Plain ASCII only: Windows
# PowerShell 5 doesn't read anything else right.
param([string]$Extension)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor 3072

$from = '@FROM@'
$sums = @'
@SUMS@
'@

# A 32-bit PowerShell on 64-bit Windows says x86, with the real one beside it.
$chip = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
$file = "tuffagent-windows-$($chip.ToLower()).exe"
$want = $sums -split '\r?\n' | Where-Object { $_.EndsWith("  $file") } | ForEach-Object { $_.Split(' ')[0] }
if (-not $want) { throw "There is no ready-made companion for Windows on $chip." }

$temp = Join-Path ([IO.Path]::GetTempPath()) "tuffagent-$([Guid]::NewGuid())"
New-Item -ItemType Directory $temp | Out-Null
try {
  Write-Host 'Downloading the TuffAgent companion...'
  $program = Join-Path $temp 'tuffagent.exe'
  Invoke-WebRequest -UseBasicParsing "$from/$file" -OutFile $program
  if ((Get-FileHash -Algorithm SHA256 $program).Hash -ne $want) { throw "The download isn't what it should be, so nothing was installed. Try again." }
  if ($Extension) { & $program install --extension $Extension } else { & $program install }
  if ($LASTEXITCODE) { throw 'The companion was not installed.' }
} finally {
  Remove-Item -Recurse -Force $temp -ErrorAction SilentlyContinue
}
