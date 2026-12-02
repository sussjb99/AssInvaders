#!/usr/bin/env bash
# Machine check for this repo.
#
# Nothing here installs anything and nothing is downloaded. The game is one HTML
# file and the tools are plain Node importing only node:*, so a machine needs
# exactly two things:
#
#   1. Node 22 or newer        - the harness drives the browser over the DevTools
#                                protocol using the GLOBAL WebSocket, which Node
#                                only provides from 22. Older Node gives you a
#                                ReferenceError in the middle of a test run,
#                                which reads like a broken game.
#   2. A Chromium-family browser - chromium, chromium-browser, google-chrome or
#                                msedge, on PATH or named by $CHROMIUM.
#
# There is no npm install step because there are no dependencies; running one
# would only create an empty node_modules and suggest otherwise.
#
#   bash setup.sh            check, then build + lint + fork suite
#   bash setup.sh --check    the checks only, in a couple of seconds
#   bash setup.sh --full     also the runtime audit and the packaged copy
#   bash setup.sh --clean    delete chromium profiles left by interrupted runs
#
# Windows: use setup.ps1 - the same checks, the same chain.
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$here"

mode=quick
for a in "$@"; do
  case "$a" in
    --check) mode=check ;;
    --full) mode=full ;;
    --clean) mode=clean ;;
    -h|--help) sed -n '2,22p' "$0"; exit 0 ;;
    *) echo "unknown option: $a"; exit 2 ;;
  esac
done

say() { printf '%-26s %s\n' "$1" "$2"; }
bad=0

# ---------------------------------------------------------------- node
if command -v node >/dev/null 2>&1; then
  node_ver="$(node --version)"
  node_major="${node_ver#v}"; node_major="${node_major%%.*}"
  if [ "$node_major" -ge 22 ] 2>/dev/null; then
    say "node" "ok - $node_ver ($(command -v node))"
  else
    say "node" "TOO OLD - $node_ver, need 22+ (the harness needs the global WebSocket)"
    bad=$((bad + 1))
  fi
else
  say "node" "MISSING"
  bad=$((bad + 1))
fi
[ -f .nvmrc ] && say "node pin" ".nvmrc wants $(cat .nvmrc) - the same major CI uses"

# ---------------------------------------------------------------- browser
browser=""
if [ -n "${CHROMIUM:-}" ]; then
  if [ -x "${CHROMIUM}" ] || command -v "$CHROMIUM" >/dev/null 2>&1; then browser="$CHROMIUM"; fi
else
  for cand in chromium chromium-browser google-chrome google-chrome-stable msedge \
              "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
              "/Applications/Chromium.app/Contents/MacOS/Chromium" \
              "/mnt/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"; do
    # names on PATH need command -v; only absolute paths can be tested with -x
    if command -v "$cand" >/dev/null 2>&1 || [ -x "$cand" ]; then
      browser="$(command -v "$cand" 2>/dev/null || printf '%s' "$cand")"
      break
    fi
  done
fi

if [ -n "$browser" ]; then
  # preflight the browser itself, so a broken browser never masquerades as a
  # broken game (this exact confusion cost a day once)
  prof="$(mktemp -d "${TMPDIR:-/tmp}/assinv-setup-XXXXXX")"
  if "$browser" --headless=new --disable-gpu --no-sandbox --user-data-dir="$prof" \
       --virtual-time-budget=2000 --dump-dom about:blank 2>/dev/null | grep -q '<html'; then
    say "browser" "ok - $browser"
  else
    say "browser" "FOUND BUT CANNOT START HEADLESS - $browser"
    bad=$((bad + 1))
  fi
  rm -rf "$prof"
else
  say "browser" "MISSING - chromium/chrome/msedge, or set CHROMIUM=/path/to/browser"
  case "$(uname -s)" in
    Linux*) echo "   try: sudo apt-get install -y chromium   (Debian/Ubuntu) or  sudo dnf install -y chromium" ;;
    Darwin*) echo "   try: brew install --cask chromium   or use the Google Chrome app" ;;
    *) echo "   try: winget install Google.Chrome   then re-run this script" ;;
  esac
  bad=$((bad + 1))
fi

# ---------------------------------------------------------------- required
# python3 assembles the single file: tools/bundle.py inlines the PNGs and WAVs.
# It also serves the dev build, the only way a page can read its own assets/
# folder (a file:// page is not allowed to fetch from its own directory).
if command -v python3 >/dev/null 2>&1; then
  say "python3" "ok - $(python3 --version 2>&1) - the builder, and 'npm run serve'"
else
  say "python3" "MISSING - tools/bundle.py builds the game and needs it"
  echo "   Debian/Ubuntu: sudo apt-get install -y python3"
  echo "   Fedora/RHEL:   sudo dnf install python3"
  echo "   macOS:         xcode-select --install   (or brew install python)"
  bad=$((bad + 1))
fi
if [ -n "${CHROMIUM:-}" ]; then say "\$CHROMIUM" "$CHROMIUM"; else
  [ -n "$browser" ] && ! command -v "$browser" >/dev/null 2>&1 && say "hint" "export CHROMIUM='$browser'"
fi

# ---------------------------------------------------------------- leftovers
# A killed probe leaves its throwaway chromium profile behind, and a pile of
# zombie chromia starves the next run. Clean only our own profile names.
profiles="$(find "${TMPDIR:-/tmp}" -maxdepth 1 -name 'assinv-*' -type d 2>/dev/null | wc -l | tr -d ' ')"
size="$(find "${TMPDIR:-/tmp}" -maxdepth 1 -name 'assinv-*' -type d -print0 2>/dev/null | xargs -0 du -ch 2>/dev/null | tail -1 | cut -f1)"
zombies="$(pgrep -c -f 'user-data-dir=/.*assinv-' 2>/dev/null | tr -dc '0-9')"
zombies="${zombies:-0}"
if [ "$profiles" != 0 ] || [ "$zombies" != 0 ]; then
  say "leftovers" "$profiles throwaway profile(s) ($size), $zombies chromium process(es) running"
  if [ "$mode" = clean ]; then
    pkill -f 'user-data-dir=/.*assinv-' 2>/dev/null
    sleep 1
    find "${TMPDIR:-/tmp}" -maxdepth 1 -name 'assinv-*' -type d -exec rm -rf {} + 2>/dev/null
    say "cleaned" "profiles removed (nothing else in ${TMPDIR:-/tmp} was touched)"
    exit 0
  fi
  echo "   if a run ever hangs, re-run with --clean: it kills only chromium using one of our profiles."
fi
[ "$mode" = clean ] && { say "leftovers" "none"; exit 0; }

[ "$bad" -gt 0 ] && { echo; echo "NOT READY - fix the items above. Nothing else is needed: no dependencies to install."; exit 2; }

if [ "$mode" = check ]; then
  echo; echo "READY - Node and a browser are both usable. 'npm run build' then 'npm test'."
  exit 0
fi

# ---------------------------------------------------------------- the chain CI runs
run() {
  printf '\n=== %s ===\n' "$1"
  if shift && eval "$*"; then say "step" "ok"; else say "step" "FAILED: see above"; return 1; fi
}
fails=0
run "build the single file" "python3 tools/bundle.py" || fails=$((fails + 1))
run "static scan" "node tools/lint-scan.mjs" || fails=$((fails + 1))
run "MANIFEST.md still matches git ls-files" "node tools/manifest-check.mjs" || fails=$((fails + 1))
run "fork suite (modes, layouts, the game over CDP)" "bash test/fork-test.sh" || fails=$((fails + 1))
if [ "$mode" = full ]; then
  run "invariant audit, 60 s of autoplay" "node tools/audit.mjs assinvaders.html 60" || fails=$((fails + 1))
  run "package the web folder" "node tools/package-web.mjs" || fails=$((fails + 1))
  run "fork suite against the packaged copy" "node test/fork-check.mjs dist-web/ass-invaders-web/index.html" || fails=$((fails + 1))
fi

echo
if [ "$fails" -eq 0 ]; then
  echo "READY - everything above is green. Play it with: npm run play   (or open assinvaders.html)"
else
  echo "NOT READY - $fails step(s) failed. The browser and Node checks above passed, so the failure is real."
  exit 1
fi
