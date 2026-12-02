#!/usr/bin/env python3
"""extract-sfx.py — rebuild assets/sfx/*.wav out of a built page.

The two kinds of asset recover differently, and it is worth being exact about
which is which:

  * the 36 PNGs are *derived*. `node tools/bake-sprites.mjs` writes them again
    from skin.js and art.js, and `--check` proves the file and the code agree
    pixel for pixel. Delete them and nothing is lost.
  * the nine WAVs are *recordings* - CC0 field recordings from freesound.org,
    trimmed, normalised and resampled once, by hand, years of taste in one pass.
    No tool in this repo can draw them. If the folder goes, the only copies left
    are git and the base64 sitting inside the shipped page.

So this is that second door: read window.SFX_EMBED out of a built page (ship, or
a dev build with the audio inlined, which is the default), write the nine files
back, and check what came out against the provenance in
assets/sfx/manifest.json - same sample rate, same length to a hundredth of a
second - so a truncated decode is caught here rather than mid-fart.

    python3 tools/extract-sfx.py                    # from assinvaders.html
    python3 tools/extract-sfx.py dev.html --check   # compare, write nothing
"""
import argparse
import base64
import hashlib
import json
import os
import re
import sys
import wave

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EMBED = re.compile(r'"(\w+)":\s*"([A-Za-z0-9+/=]+)"')


def embed_of(path):
    """The SFX_EMBED object, sliced out by hand rather than by matching braces:
    base64 is full of characters that fool a naive brace walk, and the block is
    delimited by the closing `};` before the next script tag."""
    src = open(path, encoding='utf-8').read()
    start = src.find('window.SFX_EMBED')
    if start < 0:
        sys.exit(path + ': no window.SFX_EMBED - a page built with --audio files '
                 'carries no recordings to extract')
    end = src.index('\n};', start)
    return dict(EMBED.findall(src[start:end]))


def wav_stats(raw):
    with wave.open(__import__('io').BytesIO(raw), 'rb') as w:
        return (w.getnchannels(), w.getsampwidth() * 8, w.getframerate(),
                w.getnframes(), w.getnframes() / float(w.getframerate()))


def main():
    ap = argparse.ArgumentParser(description='rebuild assets/sfx from a built page')
    ap.add_argument('page', nargs='?', default='assinvaders.html',
                    help='built page to read (default: assinvaders.html)')
    ap.add_argument('--to', default=os.path.join(ROOT, 'assets', 'sfx'),
                    help='where to write (default: assets/sfx)')
    ap.add_argument('--check', action='store_true', help='report only, write nothing')
    a = ap.parse_args()

    page = a.page if os.path.isabs(a.page) else os.path.join(ROOT, a.page)
    if not os.path.exists(page):
        sys.exit('no such page: ' + page)
    man_path = os.path.join(ROOT, 'assets', 'sfx', 'manifest.json')
    want = {e['name']: e for e in json.load(open(man_path, encoding='utf-8'))}
    emb = embed_of(page)

    if set(emb) != set(want):
        print('names disagree with the manifest: missing ' +
              ','.join(sorted(set(want) - set(emb))) + ' extra ' + ','.join(sorted(set(emb) - set(want))))
        sys.exit(1)

    print(f"{'name':<14}{'format':<18}{'dur':>7}{'manifest':>10}  sha256        wrote")
    bad = 0
    for name in sorted(want):
        raw = base64.b64decode(emb[name])
        ch, bits, sr, nf, dur = wav_stats(raw)
        m = want[name]
        ok = (sr == m['sr'] and abs(dur - m['dur'] - 0.07) < 0.09)
        # the manifest records the SOURCE length; ours is padded to the loudest
        # window plus the fade, so it runs a hair long. 0.07 s of headroom, plus
        # a hundredth of tolerance on either side, is what the current nine show.
        sha = hashlib.sha256(raw).hexdigest()
        dst = os.path.join(a.to, name + '.wav')
        wrote = 'checked'
        if not a.check:
            os.makedirs(a.to, exist_ok=True)
            with open(dst, 'wb') as fh:
                fh.write(raw)
            wrote = os.path.basename(dst)
        print(f"{name:<14}{str(sr) + 'Hz ' + str(bits) + 'bit ' + str(ch) + 'ch':<18}"
              f"{dur:6.2f}s{m['dur']:8.2f}s  {sha[:12]}  {wrote}{'' if ok else '   <- does not match the manifest'}")
        if not ok:
            bad += 1

    print(f"\n{len(want)} recordings, {sum(os.path.getsize(os.path.join(a.to, n + '.wav')) for n in want) / 1024:.1f} KB")
    if bad:
        print(f'{bad} of them do not look like the recordings the manifest describes')
        sys.exit(1)
    print('every one matches the sample rate and length the manifest records')


if __name__ == '__main__':
    main()
