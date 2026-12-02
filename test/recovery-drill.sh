#!/usr/bin/env bash
# test/recovery-drill.sh — wreck the media, rebuild it, prove nothing was lost.
#
# Two kinds of asset, two ways back, and the project should be able to say which
# is which in one command:
#
#   assets/sprites/*.png  derived.   bake-sprites.mjs writes them from skin.js
#                                    and art.js; --check proves file == code.
#   assets/sfx/*.wav      recorded.  Nothing here can re-draw them. The only
#                                    copies are git and the base64 inside a built
#                                    page, so extract-sfx.py reads them back out
#                                    and checks them against the manifest.
#
# So: copy the tree, delete every PNG and WAV in the copy, run both tools,
# rebuild dev.html, and compare. The promise being tested is byte-for-byte
# recovery - sha256 of every file before and after - and then that the rebuilt
# copy passes the real suite. The working tree is never touched; the copy lives
# in dist/, which is gitignored, and the script refuses any other target.
#
#   npm run test:recovery          (or: bash test/recovery-drill.sh)
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
drill="$here/dist/drill"
case "$drill" in
  */dist/drill) ;;
  *) echo "refusing to run: the copy must live under dist/ (gitignored)"; exit 1 ;;
esac
fails=0
bad() { printf '  ^^^ %s\n' "$*"; fails=$((fails + 1)); }
say() { printf '\n=== %s\n' "$*"; }

say "0. what is on disk"
png_n=$(ls "$here"/assets/sprites/*.png 2>/dev/null | wc -l)
wav_n=$(ls "$here"/assets/sfx/*.wav 2>/dev/null | wc -l)
echo "$png_n PNG, $wav_n WAV"
[ "$png_n" -eq 36 ] || bad "expected 36 PNG in the repo, found $png_n"
[ "$wav_n" -eq 9 ] || bad "expected 9 WAV in the repo, found $wav_n"

say "1. hash everything before anything is deleted"
( cd "$here" && sha256sum assets/sprites/*.png assets/sfx/*.wav ) > "$here/dist/recovery-before.sha"
total=$(wc -l < "$here/dist/recovery-before.sha")
echo "hashed $total files"

say "2. scratch copy of the tree (no .git, no dist, no shots)"
rm -rf "$drill"; mkdir -p "$drill"
tar -c --exclude=.git --exclude=dist --exclude=shots --exclude=dist-web --exclude=node_modules -C "$here" . | tar -x -C "$drill"
du -sh "$drill" | xargs echo "copy:"

say "3. delete the media in the copy"
rm -f "$drill"/assets/sprites/*.png "$drill"/assets/sfx/*.wav
echo "png: $(ls "$drill"/assets/sprites/*.png 2>/dev/null | wc -l)   wav: $(ls "$drill"/assets/sfx/*.wav 2>/dev/null | wc -l)   manifests: $(ls "$drill"/assets/sprites/manifest.json "$drill"/assets/sfx/manifest.json 2>/dev/null | wc -l)"

say "4. rebuild the PNGs from the drawing code"
( cd "$drill" && node tools/bake-sprites.mjs ) 2>&1 | tail -2
png_now=$(ls "$drill"/assets/sprites/*.png 2>/dev/null | wc -l)
[ "$png_now" -eq 36 ] || bad "bake wrote $png_now PNG, expected 36"

say "5. rebuild the WAVs out of the shipped page"
( cd "$drill" && python3 tools/extract-sfx.py ) 2>&1 | tail -3
wav_now=$(ls "$drill"/assets/sfx/*.wav 2>/dev/null | wc -l)
[ "$wav_now" -eq 9 ] || bad "extractor wrote $wav_now WAV, expected 9"

say "6. every rebuilt file against the hash taken before the deletion"
( cd "$drill" && sha256sum assets/sprites/*.png assets/sfx/*.wav ) > "$here/dist/recovery-after.sha"
same=$(grep -cxF -f "$here/dist/recovery-before.sha" "$here/dist/recovery-after.sha" || true)
echo "byte-identical: $same of $total"
[ "$same" -eq "$total" ] || { echo "--- what differs ---"; comm -23 <(sort "$here/dist/recovery-before.sha") <(sort "$here/dist/recovery-after.sha") | head -8; bad "only $same of $total files came back byte-identical"; }

say "7. and do the rebuilt PNGs agree with the code, pixel for pixel?"
( cd "$drill" && node tools/bake-sprites.mjs --check ) 2>&1 | tail -1

say "8. rebuild dev.html from the rebuilt assets"
( cd "$drill" && python3 tools/bundle.py --dev ) 2>&1 | sed -n '1p;4p'
if cmp -s "$drill/dev.html" "$here/dev.html"; then
  echo "dev.html byte-identical to the repo's ($(stat -c %s "$drill/dev.html") B)"
else
  bad "the rebuilt dev.html differs from the repo's: drill $(sha256sum "$drill/dev.html" | cut -c1-12) vs repo $(sha256sum "$here/dev.html" | cut -c1-12)"
fi

say "9. does the rebuilt page load what was rebuilt, and pass the suite?"
port=$(python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1]);s.close()')
( cd "$drill" && python3 -m http.server "$port" --directory . >/dev/null 2>&1 ) &
srv=$!
for _ in 1 2 3 4 5 6 8 10; do (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null && break; sleep 0.3; done
( cd "$drill" && node tools/audio-probe.mjs "http://127.0.0.1:$port/dev.html" ) 2>&1 |
  grep -E "sample bank|game booted|what the bar" | head -3
( cd "$drill" && node test/fork-check.mjs "http://127.0.0.1:$port/dev.html" ) > "$here/dist/recovery-suite.log" 2>&1
kill $srv 2>/dev/null
p=$(grep -c '^PASS' "$here/dist/recovery-suite.log"); f=$(grep -c '^FAIL' "$here/dist/recovery-suite.log")
echo "suite against the rebuilt copy: $p PASS, $f FAIL"
[ "$f" -eq 0 ] && [ "$p" -gt 100 ] || bad "the rebuilt copy did not pass the suite (log: dist/recovery-suite.log)"

say "verdict"
if [ "$fails" -eq 0 ]; then
  echo "RECOVERY OK - $total media files deleted from a copy and $same came back byte-identical,"
  echo "the rebuilt dev.html matches the repo's, and that copy passes the suite."
  echo "copy left at $drill"
  exit 0
fi
echo "RECOVERY FAIL - $fails thing(s) above did not hold (copy: $drill)"
exit 1
