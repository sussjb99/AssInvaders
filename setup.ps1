# Machine check for this repo (Windows). The Linux/macOS equivalent is setup.sh.
#
# Nothing is installed or downloaded. This project needs exactly two things:
#
#   1. Node 22 or newer  - the harness drives the browser over the DevTools
#                          protocol using the GLOBAL WebSocket, which Node only
#                          provides from 22. On older Node a test run dies with
#                          a ReferenceError that reads like a broken game.
#   2. A Chromium-family browser - Chrome or Edge, on PATH, or pointed at by the
#                          CHROMIUM environment variable.
#
# There is no npm install step: the tools import only node:* and the game is one
# HTML file, so there are no dependencies to fetch.
#
#   powershell -File setup.ps1            check, then build + lint + the suite
#   powershell -File setup.ps1 -Check     the checks only
#   powershell -File setup.ps1 -Full      also the runtime audit and the package
#   powershell -File setup.ps1 -Clean     drop chromium profiles left by runs
#
param(
  [switch]$Check,
  [switch]$Full,
  [switch]$Clean
)

$ErrorActionPreference = 'Continue'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $here
$bad = 0
$stepFail = 0

function Say($label, $text) { Write-Host ("{0,-22} {1}" -f $label, $text) }

# ---------------------------------------------------------------- node
$node = Get-Command node -ErrorAction SilentlyContinue
if ($null -ne $node) {
  $v = (& node --version)
  $major = [int](($v -replace '^v', '') -split '\.')[0]
  if ($major -ge 22) {
    Say node "ok - $v ($($node.Source))"
  } else {
    Say node "TOO OLD - $v, need 22+ (the harness needs the global WebSocket)"
    $bad++
  }
} else {
  Say node "MISSING - install Node 22+ from nodejs.org, or: winget install OpenJS.NodeJS.LTS"
  $bad++
}
if (Test-Path .nvmrc) { Say "node pin" ".nvmrc wants $(Get-Content .nvmrc -First 1)" }

# ---------------------------------------------------------------- browser
$browser = $null
$candidates = @()
if ($env:CHROMIUM) { $candidates += $env:CHROMIUM }
foreach ($name in @('chromium', 'chrome', 'google-chrome', 'msedge')) {
  $c = Get-Command $name -ErrorAction SilentlyContinue
  if ($null -ne $c) { $candidates += $c.Source }
}
$programFiles = ${env:ProgramFiles(x86)}
$candidates += @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "$programFiles\Google\Chrome\Application\chrome.exe",
  "$programFiles\Microsoft\Edge\Application\msedge.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
)
foreach ($c in $candidates) {
  if ($c -and (Test-Path $c)) { $browser = $c; break }
}

if ($browser) {
  # Preflight the browser itself so a broken browser cannot masquerade as a
  # broken game. One throwaway profile: Chromium 136+ refuses the default one.
  $prof = Join-Path $env:TEMP ("assinv-setup-" + [guid]::NewGuid().ToString('N').Substring(0, 8))
  $dump = & $browser --headless=new --disable-gpu --no-sandbox "--user-data-dir=$prof" --virtual-time-budget=2000 --dump-dom about:blank 2>$null
  if (($dump | Out-String) -match '<html') {
    Say browser "ok - $browser"
  } else {
    Say browser "FOUND BUT CANNOT START HEADLESS - $browser"
    $bad++
  }
  Remove-Item -Recurse -Force $prof -ErrorAction SilentlyContinue
} else {
  Say browser "MISSING - install Chrome or Edge (winget install Google.Chrome), or set CHROMIUM=path"
  $bad++
}

# ---------------------------------------------------------------- leftovers
$leftovers = @(Get-ChildItem -Path $env:TEMP -Filter 'assinv-*' -Directory -ErrorAction SilentlyContinue)
if ($Clean) {
  Get-CimInstance Win32_Process -Filter "Name='chrome.exe' OR Name='msedge.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -match 'user-data-dir=.*assinv-' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  foreach ($d in $leftovers) { Remove-Item -Recurse -Force $d.FullName -ErrorAction SilentlyContinue }
  Say cleaned "$($leftovers.Count) throwaway profile(s) removed (nothing else touched)"
  exit 0
}
if ($leftovers.Count -gt 0) {
  Say leftovers "$($leftovers.Count) chromium profile(s) left by interrupted runs - re-run with -Clean"
}

if ($bad -gt 0) {
  Write-Host ""
  Write-Host "NOT READY - fix the items above. There is nothing else to install: no dependencies."
  exit 2
}
if ($Check) {
  Write-Host ""
  Write-Host "READY - Node, Python and a browser are usable. Build with 'python tools/bundle.py', open assinvaders.html in your browser to play."
  exit 0
}

# ---------------------------------------------------------------- the checks that work here
function Run($label, [scriptblock]$body) {
  Write-Host ""
  Write-Host "=== $label ==="
  & $body
  if ($LASTEXITCODE -eq 0) { Say step "ok" } else { Say step "FAILED: see above"; $script:stepFail++ }
}

Run "build the single file" { python tools/bundle.py }
Run "static scan" { node tools/lint-scan.mjs }

if (Get-Command bash -ErrorAction SilentlyContinue) {
  Run "fork suite (modes, layouts, the game over CDP)" { bash test/fork-test.sh }
} else {
  Write-Host ""
  Write-Host "bash not on PATH, so test/fork-test.sh is skipped. Run the Node suite directly instead:"
  Run "fork suite, Node driver (125 checks)" { node test/fork-check.mjs }
}

if ($Full) {
  Run "invariant audit, 60 s of autoplay" { node tools/audit.mjs assinvaders.html 60 }
  Run "package the web folder" { node tools/package-web.mjs }
  Run "fork suite against the packaged copy" { node test/fork-check.mjs dist-web/ass-invaders-web/index.html }
}

Write-Host ""
if ($stepFail -eq 0) {
  Write-Host "READY - everything above is green. Play it by double-clicking assinvaders.html."
} else {
  Write-Host "NOT READY - $stepFail step(s) failed. Node and the browser checks passed, so the failure is real."
  exit 1
}
