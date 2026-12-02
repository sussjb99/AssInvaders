#!/usr/bin/env python3
"""bundle.py — assemble the single-file Ass Invaders page.

    python3 tools/bundle.py                  -> assinvaders.html   (everything inlined)
    python3 tools/bundle.py --dev            -> dev.html           (PNGs as sibling files)
    python3 tools/bundle.py -o out.html      -> somewhere else
    python3 tools/bundle.py --src DIR        -> build from a COPY of src/ (the preview rig)

The game is one HTML file when it ships: no server, no asset folder, works from
file://. During development the same page can be built to read its PNGs and WAVs
from assets/ as ordinary files, which is what makes them editable and reviewable
(see ASSET_MODE below). The two builds differ ONLY in how the assets are
delivered; the code, the art and the claims are the same either way.

The nine WAV recordings are inlined in BOTH builds by default, and that is a
deliberate exception to the external-assets rule. A file:// page may not fetch()
its own folder, while <img> of that same folder works fine — so an external sound
bank left a double-clicked dev page looking exactly right (all 36 PNGs on screen)
while losing only the farts, which a player hears as "some sounds are missing".
Sound is not the thing under review during art editing, so it rides inside the
page. --audio files puts them back on disk, and then the page must be served.

The build is deterministic: files are taken in sorted order, base64 is not
wrapped, line endings are LF, and nothing writes a timestamp into the page, so
the same inputs always produce the same bytes and the same sha256.

No dependencies beyond the Python standard library.
"""

import argparse
import base64
import hashlib
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Dependency order: each module reads the globals the ones before it define.
# assets.js goes first: it is what knows where a PNG or a WAV comes from.
MODULES = ['assets.js', 'art.js', 'skin.js', 'sfx.js', 'sfx2.js', 'game.js']

SPRITES = os.path.join(ROOT, 'assets', 'sprites')

SHELL = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<!-- Ass Invaders — Copyright (C) 2026 sussjb99 — GPL-3.0-only.
     This program is free software: you can redistribute it and/or modify it
     under the terms of the GNU General Public License, version 3. It comes
     with ABSOLUTELY NO WARRANTY; see LICENSE.txt for the full text. The nine
     recordings inlined below are CC0 and are not re-licensed by this. -->
<meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no">
<title>Ass Invaders</title>
<meta name="description" content="Ass Invaders: 24 marching arses, one plunger-toilet, four umbrellas. Single-file HTML5 game.">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%230d0b13'/%3E%3Cellipse cx='12' cy='17' rx='7' ry='9' fill='%23d8845a'/%3E%3Cellipse cx='21' cy='17' rx='7' ry='9' fill='%23e0925f'/%3E%3Crect x='9' y='6' width='14' height='4' rx='2' fill='%233f6fb5'/%3E%3C/svg%3E">
<style>
  :root { --bg:#0d0b13; --ink:#f3eee7; --dim:#9a93ab; --gold:#ffd23f; --fart:#8ce05a; }
  * { box-sizing: border-box; }
  html, body { height: 100%; margin: 0; background: radial-gradient(1400px 700px at 50% -10%, #241d31, var(--bg) 70%);
    color: var(--ink); font: 14px/1.45 ui-sans-serif, system-ui, sans-serif; overflow: hidden;
    -webkit-user-select: none; user-select: none; }
  #wrap { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 8px; padding: 8px; }
  #stage { display: block; width: auto; height: auto; max-width: 100%; max-height: calc(100% - 58px);
    aspect-ratio: 1280 / 720; background: #07101c; border: 1px solid #2c2739; border-radius: 10px;
    touch-action: none; cursor: pointer; }
  #bar { display: flex; align-items: center; gap: 8px; width: 100%; max-width: 1280px; }
  #bar button { background: #241f30; color: var(--ink); border: 1px solid #3b3450; border-radius: 8px;
    padding: 7px 13px; font: inherit; cursor: pointer; touch-action: manipulation; }
  #bar button:hover { background: #332b45; border-color: var(--gold); }
  #bar .hint { color: var(--dim); font-size: 12px; margin-left: auto; }
  #audio-state { color: var(--fart); font-size: 12px; }
  @media (pointer: fine) { #pad { display: none; } }               /* keyboard users get the bar */
  @media (pointer: coarse) { #bar button { padding: 12px 18px; } } /* thumbs need a bigger target */
</style>
</head>
<body>
<div id="wrap">
  <canvas id="stage" width="1280" height="720" aria-label="Ass Invaders game board"></canvas>
  <div id="bar">
    <span id="pad">
      <button data-act="left" aria-label="left">&#9664;</button>
      <button data-act="right" aria-label="right">&#9654;</button>
      <button data-act="fire" aria-label="fire">FIRE</button>
    </span>
    <button data-act="pause">pause</button>
    <button data-act="quit">quit</button>
    <button id="mute">sound on</button>
    <span class="hint">arrows / A&nbsp;D steer &middot; SPACE fire &middot; G group fart &middot; <span id="audio-state">audio: loading&hellip;</span></span>
  </div>
</div>
"""

LICENCE_BANNER = ('/* Ass Invaders — Copyright (C) 2026 sussjb99 — SPDX-License-Identifier: GPL-3.0-only\n'
                  '   Full licence text: LICENSE.txt at the repo root and beside this file in\n'
                  '   the packaged folder. No warranty; redistribution permitted under GPL-3. */')


def read_module(src_root, name):
    path = os.path.join(src_root, 'src', name)
    if not os.path.exists(path):
        sys.exit(f'bundle: {path} is missing')
    with open(path, 'r', encoding='utf-8') as fh:
        src = fh.read()
    if '</script' in src:
        sys.exit(f'bundle: {name} contains a script end tag and would break the bundle')
    return src


def sfx_names():
    """the nine recordings, in the order the manifest lists them (stable, so the
    build is reproducible regardless of directory order)"""
    manifest = os.path.join(ROOT, 'assets', 'sfx', 'manifest.json')
    with open(manifest, 'r', encoding='utf-8') as fh:
        return [e['name'] for e in json.load(fh)]


def sfx_embed():
    names = sfx_names()
    lines = []
    for name in sorted(names):
        path = os.path.join(ROOT, 'assets', 'sfx', name + '.wav')
        if not os.path.exists(path):
            sys.exit(f'bundle: assets/sfx/{name}.wav is listed in the manifest but missing')
        with open(path, 'rb') as fh:
            b64 = base64.b64encode(fh.read()).decode('ascii')
        lines.append('    ' + json.dumps(name) + ': ' + json.dumps(b64))
    return ',\n'.join(lines)


def sprites(mode='auto', report=True):
    """The PNGs to ship, keyed the way src/assets.js asks for them
    ('sprites/peach-f0.png').

    The manifest written by tools/bake-sprites.mjs records the sha256 of the
    bytes the SHADER produced. So a file whose bytes no longer match was edited
    by hand — which is the whole point of keeping them external — and that is
    reported, never treated as an error.

    mode:
      all     every PNG goes into the page (what the art looks like on disk)
      edited  only the files that differ from the shader's output
      auto    edited + any file not in the manifest (default). A sprite nobody
              touched is left to the renderer, which bake-sprites --check has
              proven draws the same pixels, so the file costs nothing.
      none    no PNGs at all: the procedural renderer draws the whole cast.
    """
    manifest = os.path.join(SPRITES, 'manifest.json')
    entries = []
    if os.path.exists(manifest):
        with open(manifest, 'r', encoding='utf-8') as fh:
            man = json.load(fh)
            entries = (list(man.get('sprites', [])) + list(man.get('props', []))
                       + list(man.get('backgrounds', [])))
    on_disk = sorted(f for f in os.listdir(SPRITES) if f.endswith('.png')) if os.path.isdir(SPRITES) else []
    listed = {e['file'] for e in entries}

    out, edited, unlisted, skipped = {}, [], [], []
    for e in entries:
        name = e['file']
        path = os.path.join(SPRITES, name)
        if not os.path.exists(path):
            sys.exit(f'bundle: assets/sprites/{name} is listed in the manifest but missing')
        with open(path, 'rb') as fh:
            raw = fh.read()
        hand = hashlib.sha256(raw).hexdigest() != e.get('sha256')
        if hand:
            edited.append(name)
        if mode == 'all' or (mode in ('auto', 'edited') and hand):
            out['sprites/' + name] = base64.b64encode(raw).decode('ascii')
        else:
            skipped.append(name)
    for name in unlisted_extra(on_disk, listed):
        unlisted.append(name)
        path = os.path.join(SPRITES, name)
        if mode in ('all', 'auto'):
            with open(path, 'rb') as fh:
                out['sprites/' + name] = base64.b64encode(fh.read()).decode('ascii')
    if report:
        if edited:
            print('note: ' + str(len(edited)) + ' sprite PNG(s) edited by hand, and the game will use them: '
                  + ', '.join(edited))
        for f in unlisted:
            print('note: assets/sprites/' + f + ' is on disk but in no manifest - '
                  + ('bundled as new art' if f in out else 'not bundled')
                  + '. Register it with: node tools/bake-sprites.mjs')
        if mode in ('auto', 'edited') and skipped:
            print('note: ' + str(len(skipped)) + ' art PNG(s) match what the code draws, so they are '
                  'not inlined (skin.js/art.js draw them identically). --sprites all forces them in.')
    return out


def unlisted_extra(on_disk, listed):
    return sorted(f for f in on_disk if f not in listed)


def build(src_root, dev=False, mode='auto', audio='inline'):
    pngs = {}
    head = '<script>' + LICENCE_BANNER
    if audio == 'inline':
        # both builds by default: the recordings ride inside the page, so a page
        # opened from disk still sounds like the game and not like a synth demo
        head += '\n/* nine CC0 recordings, inlined: see assets/sfx/manifest.json */\n' + \
                'window.SFX_EMBED = {\n' + sfx_embed() + '\n};\n</script>'
    else:
        # no embed, so close the banner's own script tag: leaving it open means the
        # next <script> is parsed as JavaScript, the page dies with "Unexpected
        # token '<'", and ASSET_ROOT is never set - a build that looks like it
        # works and quietly draws everything procedurally
        head += '\n</script>'
    if dev:
        # the art stays as sibling files, because that is the part under review.
        # sfx2.js fetches from assets/sfx/ only when there is no embed above.
        head += '\n<script>window.ASSET_ROOT = \'assets/\';\n</script>'
    else:
        pngs = sprites(mode)
        head += '\n<script>window.ASSET_DATA = ' + json.dumps(
            {k: pngs[k] for k in sorted(pngs)}, separators=(',', ':')) + ';</script>'
    body = head
    for name in MODULES:
        body += '\n<script>\n' + read_module(src_root, name).rstrip() + '\n</script>'
    return SHELL + body + '\n</body>\n</html>\n', pngs


def main():
    ap = argparse.ArgumentParser(description='bundle the single-file Ass Invaders page')
    ap.add_argument('-o', '--out', help='output file (default: assinvaders.html at the repo root)')
    ap.add_argument('--src', help='build from a copy of src/ in this directory (the preview rig)')
    ap.add_argument('--dev', action='store_true',
                    help='build dev.html: the PNGs are referenced as sibling files instead of inlined')
    ap.add_argument('--audio', choices=['inline', 'files'], default='inline',
                    help='where the nine WAV recordings come from (default inline, in both builds: a '
                         'file:// page cannot fetch them; files means the page must be served)')
    ap.add_argument('--sprites', choices=['auto', 'all', 'edited', 'none'], default='auto',
                    help='which PNGs go into the shipped page (default auto: only the ones that '
                         'differ from what the renderer draws)')
    ap.add_argument('--print-sha', action='store_true', help='print the sha256 of the output')
    args = ap.parse_args()

    src_root = os.path.abspath(args.src) if args.src else ROOT
    default = 'dev.html' if args.dev else 'assinvaders.html'
    out = os.path.abspath(args.out) if args.out else os.path.join(ROOT, default)

    html, pngs_in = build(src_root, dev=args.dev, mode=args.sprites, audio=args.audio)
    with open(out, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(html)

    data = html.encode('utf-8')
    code = sum(len(read_module(src_root, m)) for m in MODULES)
    names = sfx_names()
    wav = sum(os.path.getsize(os.path.join(ROOT, 'assets', 'sfx', n + '.wav')) for n in names)
    inlined = sum(len(v) for v in pngs_in.values())
    png_on_disk = [f for f in os.listdir(SPRITES) if f.endswith('.png')] if os.path.isdir(SPRITES) else []
    png = sum(os.path.getsize(os.path.join(SPRITES, f)) for f in png_on_disk)
    print(os.path.basename(out) + f'  {len(data) / 1024:.1f} KB  sha256:{hashlib.sha256(data).hexdigest()[:12]}'
          + ('   [dev: PNGs as files]' if args.dev else ''))
    print('  code ' + f'{code / 1024:.1f}' + ' KB (' + ' + '.join(MODULES) + ')')
    if args.audio == 'files':
        print(f'  audio  {wav / 1024:.1f} KB of WAV in {len(names)} files stays in assets/sfx/ '
              '- a page that fetches them has to be served')
    else:
        print('  audio ' + f'{wav / 1024:.1f}' + f' KB of WAV in {len(names)} files, base64 -> ' +
              f'{wav * 4 / 3 / 1024:.1f}' + ' KB inline')
    if args.dev:
        print(f'  art    {png / 1024:.1f} KB of PNG in {len(png_on_disk)} files stays in assets/sprites/ '
              '- edit them freely, the page reads what is on disk')
    else:
        print('  art   ' + f'{inlined / 1024:.1f}' + ' KB of PNG inlined from '
              f'{len(pngs_in)} of {len(png_on_disk)} files on disk')
    if args.print_sha:
        print('sha256 ' + hashlib.sha256(data).hexdigest())


if __name__ == '__main__':
    main()
