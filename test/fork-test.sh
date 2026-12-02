#!/usr/bin/env bash
# Verify the Ass Invaders fork in a real browser, the same way browser-test.sh
# verifies Star Bastion: build it, then read the verdict out of the page title.
#   bash test/fork-test.sh            modes + layout sizes + console scan
#   bash test/fork-test.sh --shots    also write screenshots to shots/
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
page="file://$here/assinvaders.html"
browser="${CHROMIUM:-$(command -v chromium || command -v chromium-browser || command -v google-chrome || command -v msedge)}"
[ -n "$browser" ] || { echo "no chromium/chrome found (set CHROMIUM=/path)"; exit 2; }

echo "=== build ==="
python3 "$here/tools/bundle.py" || { echo "build failed"; exit 1; }

# Chromium 136+ refuses to run headless against the default profile; one throwaway
# profile per launch, and a preflight so a broken browser never masquerades as a
# broken game.
# Every launch gets its own profile, all of them under one parent directory, and
# the *parent* is what the exit trap removes. profile() is called inside a command
# substitution (`--user-data-dir=$(profile)`), so anything it appends to an array
# or a counter lives only in that subshell: the old trap expanded to nothing and
# left ~25 MB of chromium profile behind per launch, on every single run.
run_dir="$(mktemp -d "${TMPDIR:-/tmp}/assinv-run-XXXXXX")"
profile() { mktemp -d "$run_dir/p-XXXXXX"; }
trap 'rm -rf "$run_dir"' EXIT

"$browser" --headless=new --disable-gpu --no-sandbox --user-data-dir="$(profile)" \
  --virtual-time-budget=2000 --dump-dom about:blank 2>/dev/null | grep -q '<html' || {
  echo "preflight: $browser failed to start headless - aborting (this is the harness, not the game)"; exit 2; }

fail=0
grab() { printf '%s' "$1" | grep -o '<title>[^<]*</title>' | head -1 | sed 's/<[^>]*>//g'; }

for mode in selftest stress render quit boom; do
  dom="$("$browser" --headless=new --disable-gpu --no-sandbox --user-data-dir="$(profile)" \
         --virtual-time-budget=12000 --dump-dom "$page#$mode" 2>/dev/null)"
  title="$(grab "$dom")"
  printf '%-9s %s\n' "$mode" "${title:-<no title - script failed?>}"
  case "$title" in *"OK"*) : ;; *) echo "  ^^ the $mode run did not report OK"; fail=1 ;; esac
done

# 16:9 must survive every window shape, and nothing may spill below the fold
for size in 800,600 1366,768 500,757 1920,1080; do
  title="$(grab "$("$browser" --headless=new --disable-gpu --no-sandbox --user-data-dir="$(profile)" \
              --window-size=$size --virtual-time-budget=3000 --dump-dom "$page#layout" 2>/dev/null)")"
  printf '%-9s %s\n' "layout@" "$size  ${title:-<no title>}"
  case "$title" in *"OK"*) : ;; *) echo "  ^^ the layout at $size did not report OK"; fail=1 ;; esac
done

# zero console errors on a normal load
log="$(mktemp)"
"$browser" --headless=new --disable-gpu --no-sandbox --user-data-dir="$(profile)" \
  --enable-logging=stderr --v=0 --virtual-time-budget=5000 --dump-dom "$page" >/dev/null 2>"$log"
errs="$(grep -iE '^\s*(Uncaught|CONSOLE.*(Error|WARNING))|Uncaught (ReferenceError|TypeError|SyntaxError)' "$log" | head -5)"
if [ -n "$errs" ]; then echo "console:    FAIL"; printf '%s\n' "$errs"; fail=1; else echo "console:    clean"; fi

# the art checked into assets/sprites/ has to be the art the drawing code makes
node "$here/tools/bake-sprites.mjs" --check || { echo "  ^^ bake-sprites --check: the art files are out of step"; fail=1; }

# the real gate: samples, shading, cover destruction, waves, the flyby
node "$here/test/fork-check.mjs" || { echo "  ^^ the shipped single file failed the suite"; fail=1; }

# ...and the same gate against the build that reads its art as files. That is the
# page the edit-the-art loop uses, so the external path has to be as well tested
# as the inlined one; it needs a server because a file:// page may not read its
# own folder. Two passes, because the recordings have their own transport: the
# default dev build carries them inside the page, and `--audio files` fetches
# them instead. Both have to work, and the second one is what rots quietly if
# nobody runs it.
echo "=== dev builds: art as files over http (audio inline, then audio as files) ==="
if python3 "$here/tools/bundle.py" --dev >/dev/null; then
  devport="$(python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1]);s.close()')"
  python3 -m http.server "$devport" --directory "$here" >/dev/null 2>&1 &
  srv="$!"
  for _ in 1 2 3 4 5 6 7 8 9 10 11 12; do
    (exec 3<>/dev/tcp/127.0.0.1/"$devport") 2>/dev/null && break
    sleep 0.25
  done
  node "$here/test/fork-check.mjs" "http://127.0.0.1:$devport/dev.html" || { echo "  ^^ the dev build (art as files, audio inline) failed the suite"; fail=1; }
  if python3 "$here/tools/bundle.py" --dev --audio files >/dev/null; then
    node "$here/test/fork-check.mjs" "http://127.0.0.1:$devport/dev.html" || { echo "  ^^ the dev build with the WAVs as files failed the suite"; fail=1; }
  else
    echo "  ^^ the dev build with --audio files failed to build"; fail=1
  fi
  kill "$srv" 2>/dev/null
  # leave dev.html as the default build, so what the edit loop opens next is the
  # page the loop is documented to produce
  python3 "$here/tools/bundle.py" --dev >/dev/null
else
  echo "dev build failed"; fail=1
fi

if [ "${1:-}" = "--shots" ]; then
  mkdir -p "$here/shots"
  "$browser" --headless=new --disable-gpu --no-sandbox --user-data-dir="$(profile)" --window-size=1360,900 \
    --virtual-time-budget=2000 --screenshot="$here/shots/fork-title.png" "$page" >/dev/null 2>&1
  "$browser" --headless=new --disable-gpu --no-sandbox --user-data-dir="$(profile)" --window-size=1360,900 \
    --virtual-time-budget=9000 --screenshot="$here/shots/fork-demo.png" "$page#demo" >/dev/null 2>&1
  # 1.3 s of virtual time lands mid-blast: she has been shot once and is still
  # coming apart, so this is the frame the effect exists to produce
  "$browser" --headless=new --disable-gpu --no-sandbox --user-data-dir="$(profile)" --window-size=1360,900 \
    --virtual-time-budget=1300 --screenshot="$here/shots/fork-boom.png" "$page#boom" >/dev/null 2>&1
  echo "shots:      $here/shots/fork-{title,demo,boom,play,berha}.png"
fi

[ $fail -eq 0 ] && echo "FORK OK" || echo "FORK FAILED"
exit $fail
