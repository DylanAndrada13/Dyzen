# Desktop shortcut: open Dyzen in its own window. If Dyzen isn't running yet,
# start it first (hidden, same as the Windows autostart) and wait until it answers.
$ErrorActionPreference = 'SilentlyContinue'
$root = Split-Path -Parent $PSScriptRoot
$url = 'http://127.0.0.1:4317/#inicio'

function Test-Dyzen {
  try { (Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:4317/api/meta' -TimeoutSec 2).StatusCode -eq 200 } catch { $false }
}

if (-not (Test-Dyzen)) {
  $log = Join-Path $root 'data\dyzen.log'
  New-Item -ItemType Directory -Force (Join-Path $root 'data') | Out-Null
  Start-Process -WindowStyle Hidden -FilePath 'cmd.exe' -ArgumentList "/c cd /d `"$root`" && npm start >> `"$log`" 2>&1"
  # The first start builds the app: give it up to two minutes.
  for ($i = 0; $i -lt 120; $i++) {
    Start-Sleep -Seconds 1
    if (Test-Dyzen) { break }
  }
}

# Its own window, like an installed app (Edge, else Chrome, else the default browser).
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
$chrome = "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
if ($edge) { Start-Process $edge "--app=$url" }
elseif (Test-Path $chrome) { Start-Process $chrome "--app=$url" }
else { Start-Process $url }
