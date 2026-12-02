# Contributing

Everything the front page skips: how the media reach the page, how to repaint a
sprite and have CI accept it, what each test proves, and how the branches and
deployment are arranged. The reasoning behind the design — and the
**known limits** — is in [ASSINVADERS.md](ASSINVADERS.md).

## Reproduce it

You need **Node 22+**, **Python 3**, and a **Chromium-family browser** (chromium,
chromium-browser, google-chrome or msedge; override with `CHROMIUM=/path`).
There is nothing to `npm install` — the package has **no dependencies**: the
bundler is Python standard library, and the test tools use only Node built-ins
and the DevTools protocol.

Start with the machine check, which just verifies those two things and tells you
what is missing and how to get it on your OS:

```bash
bash setup.sh              # checks, then build + lint + the fork suite
bash setup.sh --check      # the checks only, in seconds
bash setup.sh --full       # also the runtime audit and the packaged copy
bash setup.sh --clean      # delete chromium profiles left by interrupted runs
```

On Windows the same check is `powershell -File setup.ps1` (same flags: `-Check`,
`-Full`, `-Clean`). It prefers Chrome or Edge and skips the bash-only driver if
bash is not on your PATH, running the Node suite instead.

Why Node 22 specifically: the harness drives the browser over the DevTools
protocol using the **global** `WebSocket`, which Node only provides from 22. On
older Node a test run dies with a `ReferenceError` in the middle of the suite,
which looks like a broken game rather than an old runtime.

```bash
npm run build          # src + assets -> assinvaders.html, one file, everything inlined
npm run build:dev      # dev.html: the PNGs stay ordinary files in assets/, audio inlined
npm run dev            # build:dev + serve -> http://127.0.0.1:8098/dev.html
npm run dev:audio-files # the dev build with the WAVs on disk too (needs a server)
npm test               # the game's own modes, four window sizes, then the CDP suite
npm run lint           # static scan for the bug classes that have bitten here
npm run test:audit     # minutes of autoplay with invariants checked every frame
npm run package:web    # dist-web/ass-invaders-web/{index.html,HOWTO.txt,LICENSE.txt} + a zip
npm run test:packaged  # the whole suite again, against the packaged copy
npm run test:recovery  # delete every PNG and WAV in a copy, prove they come back
npm run serve          # http://127.0.0.1:8098 — the dev build needs a server, see below
npm run shots          # the suite's screenshots into shots/ (gitignored)
npm run manifest       # MANIFEST.md still names every tracked file, exactly once
```

### `dist-web`, `dist`, and the rest

Four directories appear while you work. None of them is tracked, and only one of
them is a deliverable:

| | |
|---|---|
| **`dist-web/`** | **the distributable.** `npm run package:web` writes `ass-invaders-web/` — `index.html`, `HOWTO.txt`, `LICENSE.txt` — and `ass-invaders-web.zip`. This is what you would hand somebody, and it carries the GPL text because a GPL distribution has to. `npm run test:packaged` runs the entire suite against this folder, so "what ships" and "what was tested" are the same bytes |
| **`dist/`** | **scratch, not output.** The name is the conventional one for build artifacts, which makes it the most misleading path in the repo: the shipped file lives at the root. The only committed script that writes here is `test/recovery-drill.sh`, which keeps its deliberately wrecked copy at `dist/drill` and refuses any other target so it can never eat something you care about. Everything else in it is yours — logs, throwaway bake variants — and `rm -rf dist` is always safe |
| **`shots/`** | screenshots: `npm run shots`, `tools/preview.mjs`, `tools/face-sheet.mjs`, `tools/thrower-shot.mjs`, and the last step of the CDP suite. `test/fork-check.mjs` creates the directory itself, because a fresh clone once died on `ENOENT` one step before green |
| **`dev.html`** | the editable build: the same page with the art left as files in `assets/`. Written by `npm run build:dev` |

`node_modules/` is the fifth, and it stays empty: nothing is installed.

### The inventory, and why it is a gate

[MANIFEST.md](MANIFEST.md) names every tracked file once and says what it is.
`npm run manifest` compares that list against `git ls-files` and fails on a
documented gap, an entry that is no longer tracked, a duplicate, or a description
still written as `TODO`. It runs in CI and inside `bash setup.sh`, and
`node tools/manifest-check.mjs --write` appends a new file with a stub, so adding a
file leaves the build telling you what you owe rather than going quiet.

A manifest is only worth having because it is checked. An inventory that has
quietly drifted is worse than none, since people trust it.

## Editing the art

The media are files in the repo, so they can be reviewed and changed as files:

```bash
npm run dev                      # then open http://127.0.0.1:8098/dev.html
$EDITOR assets/sprites/peach-f0.png        # an arse
$EDITOR assets/sprites/prop-umb-ok.png     # a prop: the canopy, as art
# reload the page — the game drew the file you just saved
python3 tools/bundle.py          # reconstitute it back into one HTML file
```

Opening `dev.html` by double-clicking it works too now: the recordings are inside
the page, and `<img>` is allowed to read a sibling folder from `file://` even
though `fetch()` is not. Serving is still the better loop — reload is instant and
it is the configuration the suite exercises — but nothing about the game now
depends on it. The one difference a `file://` page makes is that its canvas becomes
*tainted*, so `alphaOf()` in `game.js` falls back to a procedural redraw when it
needs the canopy's alpha; the cover map comes out the same, 114 of 280 cells.

36 files are on offer: 15 arses (`<kind>-f<frame>.png`) and 20 props
(`prop-<name>.png` — `plungerShot-0`, `toilet-0/1`, `tp-0..2`, `poop-turd/swirl/soft-0`,
`umb-ok`, `umb-insideout`, `splat-0..3`, `fly-0/1`, `puff-0..2`), plus
`backdrop.png` — the sky and its city of porta-potties, painted once at the
1280×720 design size and *fitted* to whatever window the game gets. That is a
deliberate trade: on a 2× screen the sky is an upscale rather than native
pixels, and in exchange there is one picture to keep in step instead of one file
per device pixel ratio.

Three rules make this work, and all are worth knowing before you start:

* **A `file://` page may not read its own folder — and the two ways of loading
  media are not equally unlucky.** An `<img>` whose `src` names a sibling file
  *does* load from `file://`; `fetch()` of the same path is refused. That asymmetry
  used to bite silently: a double-clicked `dev.html` looked exactly right — all 36
  PNGs on screen — while the nine recordings fell back to synthesised farts, which
  is the most likely thing anyone would call "some sounds are missing". So the
  recordings are now inlined in **both** builds: the art stays as files because the
  art is what you edit, the sound rides inside the page because it is not. Only
  `--audio files` puts them back on disk, and then the page must be served. The bar
  under the canvas always says which you have: `9 CC0 recordings in the page`,
  `9 CC0 recordings from assets/sfx/`, or `samples unavailable — synthesis`. If you
  see the last one, you are not missing a file, you are missing a server.
* **A file that is wrong should not break the game.** `src/skin.js` draws any
  body whose PNG is missing or unreadable and `src/art.js` any prop, exactly as
  the audio engine synthesises any fart whose WAV is missing. Art can be
  half-finished and the game still plays.
* **Type `127.0.0.1`, not `localhost`.** On many machines `localhost` resolves to
  `::1` (IPv6) first, and stock Python `http.server` listens on IPv4 — so the
  browser says "connection refused" while a server is happily running one address
  family away, which is the most confusing failure this setup can produce.
  `npm run serve` tries the dual-stack bind (`--bind ::`) and falls back to IPv4,
  and prints the address to open; if `localhost` ever refuses again, that address
  is the one to type.

Keep each PNG at the size the manifest records (ranks 212×192, BIG BERHA
480×392, the toilet 194×152, a canopy 246×204). The loader rescales a file of
another size rather than clipping it, so a bigger master still lands correctly,
but `--accept` refuses one: silent rescaling hides a blurry edit.

**What the tests let you change.** The suite asserts what the pixels *do*, not
which pixels they are — flat tone bands, two eyes, a blink, a mouth wider than
the crease, a waist narrower than the hem, ink against the backdrop. Replacing
peach's sprite file with gum's passes all 143 claims; blanking it fails ten,
with names like `plump peach  fill 0, hem 1, thigh 1`. So an edit is free to
restyle a body, and caught the moment it stops reading as one.

**The review gate.** `node tools/bake-sprites.mjs --check` runs in CI and fails
on any file whose bytes differ from what the manifest recorded, because that is
an unreviewed change:

```
FAIL  peach-f0.png: bytes differ from the manifest, so this file has not been reviewed.
      open it (or: node tools/png-map.mjs peach-f0.png) and if it is the art you want:
      node tools/bake-sprites.mjs --accept
```

`--accept` re-records only the files that actually changed and marks them
`hand: true`. From then on the shader is no longer their referee — the fork
suite is. Files nobody touched keep the stronger promise and are still diffed
pixel-for-pixel against a fresh render every run.

If you wreck a file you did not mean to wreck and want the code's version back,
the tool is the restore: `node tools/bake-sprites.mjs` writes all 36 again from
`skin.js` and `art.js`. (This is not the same as `git checkout` — a prop file
that has never been committed has nothing in git to come back from.)

**The recordings do not come back that way, so there is a second door.** The nine
WAVs are recordings, not drawings: no code in this repo can produce them. If
`assets/sfx/` goes, `python3 tools/extract-sfx.py` writes them out of the base64
that already sits inside the shipped page and checks each one against the sample
rate and length its manifest records, so a truncated decode is caught there rather
than mid-fart.

**Both doors are tested by wrecking things: `npm run test:recovery`.** Delete every
PNG and every WAV from a copy of the tree, leave the two manifests, run the bake
tool and the extractor, rebuild `dev.html`: all **45 files come back
byte-identical** by sha256, the rebuilt `dev.html` is byte-identical to the one in
the repo, `--check` calls all 36 PNGs pixel-for-pixel equal to what the code draws,
and the full suite passes against that copy over http — 143 claims, external art,
inlined audio. [`test/recovery-drill.sh`](test/recovery-drill.sh) is that drill, and
it exits non-zero if any file comes back different. That drill is also how we found
that a **fresh clone could not run the suite at all**: `shots/` is gitignored, the
CDP pass ends by writing screenshots into it, and a clean checkout died on `ENOENT`
one step from green. `test/fork-check.mjs` now makes its own `shots/`.

**What goes into the shipped page.** `bundle.py` inlines the PNGs that differ
from what the drawing code produces (`--sprites auto`, the default) and leaves
the rest to the code, which `--check` has proven produces the same pixels. That
is why the shipped page is **695,379 B** while the 36 files on disk total 1.11 MB —
inlining all of them would push the page to 2.21 MB. (`--sprites all` does that if
you want the page to carry every file regardless; `--sprites none` ships the code
alone. Of that 1.11 MB the arses are 817.9 KB, the 20 props only 215.7 and the sky
78.2: paper grain does not compress, flat cartoon fills do.)

**The two builds are 8 bytes apart, and that is the design.** `dev.html` is
**695,387 B** against the shipped 695,379 B, because both carry the 467 KB of
inlined recordings and only the art transport differs: `window.ASSET_DATA = {}` in
one, `window.ASSET_ROOT = 'assets/'` in the other. The module code is byte-identical
either way — 207.9 KB of it, as `bundle.py` reports — so a size difference between
the two pages can only ever mean a media difference, and the only media that lives
outside the dev page is the 1.11 MB of PNGs you are editing.

**What stays code.** Not everything with pixels is a file, and pretending
otherwise would cost you the thing that makes those parts good: the thrower is
one continuous pose parameter (his arm sweeps 2.35 → −0.12 rad), the stink haze
wobbles with the meter, debris sparks are random per burst and shrink, the danger
line scrolls its dashes, and every word and HUD label is text in the visitor's
own font. The umbrella is the interesting middle case: its canopy *is* one file,
and the damage is a 280-cell boolean mask sampled from that file's alpha — so
re-paint a canopy and you have also changed what actually protects. BIG BERHA's
death is the same middle case at a different scale: when she is shot her sprite is
cut on a jittered 7×5 grid into 35 fragments of **her own pixels** (plus six loo
rolls, which are existing props), and the code supplies only the physics — throw,
spin, gravity, one bounce, a fade. Re-paint her and the debris changes with her;
no new art is drawn for the explosion, which is why it needs no new file.

## The pictures on the front page

`node tools/landing-shots.mjs` regenerates `docs/img/`. It boots the built page
the way the suite does and clips the capture to the canvas, so the browser chrome
and the button bar stay out of the frame: `title.webp` from a fresh load,
`play.gif` from five frames of `#demo` about half a second apart, `boom.webp` from
`#boom` mid-blast.

It does not trust its own output. Every frame is measured with the colour-family
census in `tools/png-map.mjs` — skin, flesh and ink percentages against thresholds
taken from real captures — so a black frame or a capture that missed the board
fails the run instead of shipping a dead picture, and the five GIF frames must
actually differ. The stills are written as **lossless** WebP: measured on the blast
frame, PNG 391 KB against WebP 311 KB with `compare -metric RMSE` reporting **0**,
while lossy WebP q90 reaches 43 KB but moves the image by RMSE 0.021 and JPEG q90
by 0.012, which lands on the skin gradients. The animation stays a GIF because
every renderer on GitHub shows one.

## Test modes

Append a fragment to the page URL; the verdict lands in `document.title`, which
is what the shell harnesses read.

| Mode | What it proves |
|---|---|
| `#selftest` | one scripted scenario: steering and wall clamping, one plunger in the air at a time, the march stepping and dropping, a kill paying its row value, a bomb costing a life, wiping the ranks starting the next wave, and the run ending when the lives run out |
| `#stress` | thousands of frames with the autopilot playing, asserting nothing goes `NaN`, desyncs the alive counter, or stops waves |
| `#render` | a pixel census of the real board at 1:1 — dark, skin, green, gold and blue pixels are counted, so "the scene actually painted" is a number rather than a screenshot to squint at: currently `dark=596358 skin=125535 green=999 gold=2382 blue=4260` on a 1280×720 surface |
| `#layout` | what a visitor actually gets: the board keeps its shape and the bar fits the window, at 800×600, 1366×768, 500×757 and 1920×1080 |
| `#probe` | a harness hook, not a game mode: a run frozen in `READY` mirroring the live steering state into the title, so an outside driver sending real keystrokes can read the result from the window manager |
| `#demo` | the autopilot plays, for screenshots |
| `#boom` | a viewing rig rather than a test: BIG BERHA arrives, is shot by the game's own collision code, and comes apart every 4.2 s so the blast can be watched without playing to wave 5. Click once — the browser will not let a fresh page make noise — and open `assinvaders.html#boom`. The title is stamped `BOOM OK round=3 shards=41 stink=3.4`, which is what `npm test` reads |
| `#quit` | presses the **real** quit button and reports `button=clicked state=title` |

## What is checked where

- [`test/fork-check.mjs`](test/fork-check.mjs) — drives the page over CDP
  and asserts 143 claims about it: geometry, the danger line, umbrella cloth
  sampling and blast, armour and combos, the faces straining when a poop falls
  past them, the man on the toilet, the HUD (including counting the life icons in
  ink), BIG BERHA coming apart, sound placement, pause and quit buttons, and the
  fixes recorded in [ASSINVADERS.md](ASSINVADERS.md). `npm test` runs it three times —
  the shipped page, the dev build with the recordings inline, and the dev build
  fetching them — so **429 assertions** cover the three ways media can reach the
  page. That third
  pass has already earned its keep: it caught an unclosed `<script>` in the
  external-audio build, where the next `<script>` tag was parsed as JavaScript, the
  page died on `Unexpected token '<'`, and everything drew procedurally while
  looking healthy.
- [`test/fork-test.sh`](test/fork-test.sh) — builds, runs the modes above at four
  window sizes, scans the console for errors, checks the sprite files, then calls
  the suite **twice**: against the shipped single file, and against the dev build
  served over http, so the page that reads its media as external files is as
  well tested as the one that carries them inside. `--shots` writes screenshots
  to `shots/` (gitignored).
- [`tools/audit.mjs`](tools/audit.mjs) — invariant audit: after *every* frame of
  minutes of autoplay, no NaN in any entity, `alive` equal to the number of live
  arses, one death costing one life and the run only ever ending with the lives
  at zero, no arse below the danger line, timers not negative, entities removed
  once off-screen, arrays bounded.
- [`tools/bundle.py`](tools/bundle.py) — the builder, Python standard library
  only. Folds `src/*.js` plus the PNGs and WAVs into one page; `--dev` builds the
  page that reads them from `assets/` instead. Deterministic: sorted inputs,
  unwrapped base64, no timestamp, so the same inputs give the same sha256.
  `--sprites auto|all|edited|none` says which PNGs get inlined, and
  `--audio inline|files` where the nine recordings come from (inline in both builds
  by default, because a `file://` page may not fetch them).
- [`tools/bake-sprites.mjs`](tools/bake-sprites.mjs) — the art as files: the 36
  PNGs in `assets/sprites/` (15 arses from `skin.js`, 20 props from `art.js`, one
  sky from `game.js`) are inputs the game prefers over the drawing code, and this
  tool writes them, checks them, and records which ones a human drew. `--check`
  fails on a file whose bytes differ from the manifest (an unreviewed change) and,
  for art nobody touched, diffs it **pixel for pixel** against a fresh render — the
  page it renders on is booted with `ASSETS_OFF`, so that render is the code and
  never a PNG of itself. `--accept` re-records the changed files as hand art, after
  which the fork suite — not the drawing code — is what judges them. The tool
  cross-checks its own recipe table against `ART.propVariants()`, so a prop added
  to the game without a file stops the build instead of shipping a gap.
  `png-map.mjs` is how you read one back as numbers. (The hit flash is never
  stored: `skin.js` derives it from the body.)
- [`tools/extract-sfx.py`](tools/extract-sfx.py) — the other half of the restore.
  The nine WAVs are recordings rather than drawings, so if the folder goes nothing
  can re-draw them; this reads them back out of the base64 inside a built page —
  `window.SFX_EMBED`, which both builds carry by default — writes the files, and
  checks each decoded file's sample rate and length against `assets/sfx/manifest.json`
  so a half-decoded or truncated file fails there instead of sounding wrong in game.
  `--check` reports without writing. Used in the recovery drill: 36 PNGs and 9 WAVs
  deleted, both tools run, **45 of 45 files byte-identical** afterwards.
- [`tools/audio-probe.mjs`](tools/audio-probe.mjs) — answers "why does this build
  make the sounds it makes?" from the live page: the AudioContext's state, whether
  the sample bank is ready and which of the nine names actually landed, whether the
  game is muted, what a fart call returns, and whether the voice budget drains or
  sticks — before and after one **trusted** click dispatched through the DevTools
  input domain, the only thing a browser accepts as activation. Run it on
  `dev.html`, a served `dev.html`, and `assinvaders.html` and the difference
  between the two builds stops being a matter of opinion.
- [`tools/lint-scan.mjs`](tools/lint-scan.mjs) — scope-aware static scan: a name
  declared twice in the same scope (the later one wins silently), cross-module
  calls that do not resolve, record creation sites disagreeing about fields,
  exports nothing uses.
- [`tools/manifest-check.mjs`](tools/manifest-check.mjs) — holds [MANIFEST.md](MANIFEST.md)
  to `git ls-files`: every tracked file named once, nothing listed that is not
  tracked, no `TODO` left in a description. Cheap, and it is the only thing that
  keeps a file inventory from becoming fiction.
- [`tools/verify-findings.mjs`](tools/verify-findings.mjs) — measures one claim
  per browser eval; used to confirm or refute findings before fixing them.
- [`tools/preview.mjs`](tools/preview.mjs) — renders a proposed art change into
  `shots/` from a throwaway copy of `src/`, leaving the game untouched, so the
  change can be looked at before it is allowed to land. Each variant's edits must
  match exactly once in exactly one module, or the variant is refused rather than
  quietly showing you the current game.
- [`tools/png-map.mjs`](tools/png-map.mjs) — reads a PNG back without image
  input: bounding box, colour-family histogram, an ASCII map of colour families,
  and ink density per row and column. Used to measure a reference drawing and to
  check that a rendered sprite actually contains the features it was asked for.
- [`tools/landing-shots.mjs`](tools/landing-shots.mjs) — the front-page pictures,
  measured as well as captured; see *The pictures on the front page* above.

**The art-pass instruments.** CI does not run these; they exist so a claim about
how something *looks* can be re-measured instead of re-argued, and most of the
numbers quoted in [ASSINVADERS.md](ASSINVADERS.md) came out of one of them. Each
boots the built page headlessly and reads `assinvaders.html` unless `PAGE=…` says
otherwise.

| Tool | What it measures |
|---|---|
| `sex-metrics.mjs` | the contour metrics for every arse — fill, widestAt, legGap, cleftRise, waist, hem, hip: the numbers behind "peach is plump, gum is wide, the trucker is narrow" |
| `face-probe.mjs` | the rank faces as numbers — brow and lash band heights, lower-face width at the sides and the centre |
| `face-sheet.mjs` | those faces into one contact sheet (`shots/fork-face.png`) for side-by-side review |
| `hip-probe.mjs` | a vertical scan classified row by row as ink, porcelain or other — where a body ends and the toilet begins |
| `sprite-probe.mjs` | the sprite records the game is holding: canvas size, padding, supersample factor, world size |
| `thrower-map.mjs` | the thrower's geometry — `PLAYER_Y`, `GROUND`, `FIG_H`, and the pixel region his body occupies |
| `thrower-profile.mjs` | his pixels beside the porcelain, row by row. The bug it caught: legs drawn *inside* the toilet |
| `thrower-ascii.mjs` | the thrower region as ASCII art, so a pose can be read in a terminal |
| `thrower-shot.mjs` | the thrower at idle, mid-swing and follow-through, into `shots/` |
| `strain-probe.mjs` | the strain values and the straining flag, frame by frame, as a poop falls past a rank |
| `shake-probe.mjs` | `G.shake` and `G.stink` after a hit, frame by frame — the decay curve, not the first frame |
| `umbrella-probe.mjs` | umbrella cover cell by cell before and after a bomb, and at the edge of the canopy |
| `timer-trap.mjs` | twelve thousand stepped frames hunting a timer that goes negative |
| `lives-probe.mjs` | every change of `G.lives` in a real run, beside the icon count actually painted in the HUD |
| `demo-boot.mjs` | what a fresh load is doing at 0.6 s and 2.6 s — whether it is actually playing |

### Keyboard

Key handling is asserted synthetically: `test/fork-check.mjs` dispatches
`KeyboardEvent`s at the page (steering, held keys surviving a respawn, the
buttons in the bar). The OS-level drivers that used to send real X11 keystrokes
and run the Windows `.exe` under wine went away with the desktop builds, so the
input path a browser gives you is no longer tested from outside the page. That
is the biggest remaining gap in coverage, and `#probe` is the hook that would
make re-adding it possible.

Two lessons from that era are still load-bearing in `src/game.js`, and both were
real bugs on real desktops: a key that **names itself** (`ArrowLeft`, `Space`)
decides on its own and its `code` is ignored, because an active IME reports the
same physical arrow as `code:"Convert"`; and every held key is released on
`blur`/`visibilitychange`, because a key let go while another program had focus
never sends its `keyup`.

## Branches, CI and Pages

[`.github/workflows/web.yml`](.github/workflows/web.yml) runs on push and on pull
requests: it builds the file, runs the lint scan, the manifest check, the sprite
review check, the full suite, the invariant audit and the packaged copy, uploads
`assinvaders.html` as an artifact, and publishes it to GitHub Pages as
`index.html`. One-time setup: repository Settings → Pages → **Source: GitHub
Actions**.

**Two branches, deliberately.** `publish` is the one that goes public: a single
commit holding the game as it stands, with no development history. `main` is the
working branch, which keeps that history — worth having while developing, noise
once published. Keep the remote's default on `publish`, and refresh it when work
lands on `main`:

```sh
git checkout publish
git checkout main -- .              # the current tree, still one commit
git add -A && git commit --amend --no-edit
git push origin publish
```

The two trees are meant to be **identical** — `git diff main publish` should
report nothing — which is what makes the refresh above a one-liner instead of a
merge with conflicts.

Do not `git push origin main`. It would publish the development history along with
an earlier desktop build whose licence was never verified, which is the very thing
this split exists to keep out. Both branches are gated on their own merits: the
`publish` tree passes 429 assertions, five modes, the lint scan and the recovery
drill.

## Licence for contributors

Same terms as the game: **GPL-3.0-only**, full text in
[`LICENSE.txt`](LICENSE.txt). Anything you add to `src/` lands under it, and the
banners are checked — `tools/bundle.py` stamps its `SPDX-License-Identifier:
GPL-3.0-only` notice into the page, and every module header names it. The nine
recordings in `assets/sfx/` are CC0 and their provenance is in the manifest; if
you replace one, record its source there or the audit trail is gone.
