# Manifest

Every file the repository tracks, and what it is for.

This list is **checked, not remembered**: `node tools/manifest-check.mjs` (also
`npm run manifest`, and a step in CI) compares it against `git ls-files` and fails
if a tracked file is missing here, if an entry here is no longer tracked, if
anything is listed twice, or if a description is still a `TODO`. Paths are written
exactly as `git ls-files` writes them.

Nothing generated is listed — a screenshot, a scratch log or the dev build is not
tracked. The directories those land in are described at the end.

## Root

| File | What it is |
|---|---|
| `.gitignore` | keeps out what regenerates: `dev.html`, `dist/`, `dist-web/`, `shots/`, `node_modules/`, logs |
| `.nvmrc` | Node 22 — the version the harness needs, because the browser driver uses the global `WebSocket` |
| `ASSINVADERS.md` | the design document: what the game is for, the decisions behind it, the numbers behind the claims, and the known limits |
| `CONTRIBUTING.md` | the engineering depth: setup, how media reach the page, editing art, test modes, what is checked where, branches and CI |
| `LICENSE.txt` | GPL-3.0-only, verbatim. A GPL distribution has to carry it, so `npm run package:web` copies it next to the game |
| `MANIFEST.md` | this file |
| `README.md` | the landing page: what it is, how to play it, how to build it, what is in here, licence |
| `assinvaders.html` | **the game as shipped** — one file, 695,379 bytes, sprites and recordings already inside |
| `package.json` | the scripts, the `GPL-3.0-only` field, and `repository`/`homepage`/`bugs` so the GitHub slug has one authoritative home. No dependencies, and deliberately no lockfile: nothing is installed |
| `setup.ps1` | the Windows machine check, then the gates: `-Check`, `-Full`, `-Clean` |
| `setup.sh` | the same on anything POSIX: `--check`, `--full`, `--clean` |

## `.github`

| File | What it is |
|---|---|
| `.github/FUNDING.yml` | GitHub's own convention for the **Sponsor** button: this filename, in this folder, is what makes the button appear, and it points at the ko-fi page |
| `.github/workflows/web.yml` | the only CI job: build, lint scan, sprite review check, the full suite across three media configurations, the invariant audit, the manifest check, the packaged copy, then Pages |

## `src` — the game, in six modules

| File | What it is |
|---|---|
| `src/art.js` | the props as drawing code: plunger and thrown plunger, the toilet, the loo roll, three bombs, both canopy states, four splats, the fly, three puffs. Used when the matching PNG is missing |
| `src/assets.js` | the asset loader: base64 from inside the page (`ASSET_DATA`) or files off disk (`ASSET_ROOT`), `ASSETS_OFF` to force procedural, and `null` for anything missing so the code draws it instead |
| `src/game.js` | the game: state machine, the marching grid and its squeeze, bombs and umbrella cover, the man on the toilet, HUD and words, stink/shake/flash, and BIG BERHA's disintegration |
| `src/sfx.js` | the synthesised engine: farts, flush, plunger and UI from oscillators and noise — the fallback that makes a missing sample bank a quieter game rather than a broken one |
| `src/sfx2.js` | the sample engine: the nine CC0 recordings, the cues built from them, stereo `pan` and `near`, an eleven-voice budget, one bus shared with the synthesiser |
| `src/skin.js` | the bodies: a height field, per-pixel normals, a wrapped key light, subsurface at the terminator, occlusion in the crease, then inked like a paper cutout. Also derives the hit flash rather than storing one |

## `assets/sprites` — the art as files

The game prefers these over the drawing code: 15 bodies (five kinds × three
frames) and 20 props, plus the sky. The three frames are not a walk cycle — `f0`
and `f1` are the two states every arse alternates through on each march step,
clench then spring, and `f2` is the strained body a rank holds while a poop falls
past it.

| File | What it is |
|---|---|
| `assets/sprites/backdrop.png` | the sky and its city of porta-potties, painted once at the 1280×720 design size and fitted to whatever window the game gets |
| `assets/sprites/manifest.json` | per file: its hash, its recorded size, and `hand: true` if a human accepted the pixels instead of the generated ones |
| `assets/sprites/boss-f0.png` | BIG BERHA, the wave-5 boss — 240×196, sunglasses, party hat, wings. This is also the sprite her death is cut from: 35 fragments of these pixels |
| `assets/sprites/boss-f1.png` | BIG BERHA, march frame 1 |
| `assets/sprites/boss-f2.png` | BIG BERHA, straining frame |
| `assets/sprites/gum-f0.png` | Gum — female, bubblegum-pink skin, the widest of the ranks. March frame 0 |
| `assets/sprites/gum-f1.png` | Gum, march frame 1 |
| `assets/sprites/gum-f2.png` | Gum, straining frame |
| `assets/sprites/peach-f0.png` | Peach — female, the plump body, warm skin, 106×96. March frame 0 |
| `assets/sprites/peach-f1.png` | Peach, march frame 1 |
| `assets/sprites/peach-f2.png` | Peach, straining frame |
| `assets/sprites/ruddy-f0.png` | Ruddy — male: freckles, a tan line, a blush, 112×102. March frame 0 |
| `assets/sprites/ruddy-f1.png` | Ruddy, march frame 1 |
| `assets/sprites/ruddy-f2.png` | Ruddy, straining frame |
| `assets/sprites/trucker-f0.png` | Trucker — male, denim shorts, the narrow one. March frame 0 |
| `assets/sprites/trucker-f1.png` | Trucker, march frame 1 |
| `assets/sprites/trucker-f2.png` | Trucker, straining frame |
| `assets/sprites/prop-plungerShot-0.png` | the thrown plunger: rubber bell leading, handle trailing |
| `assets/sprites/prop-toilet-0.png` | the player's toilet at rest |
| `assets/sprites/prop-toilet-1.png` | the same bowl in recoil, the frame drawn as you fire |
| `assets/sprites/prop-tp-0.png` | the loo roll, state 0 — the TP stream that can cut a poop, and the icon the LIVES row repeats |
| `assets/sprites/prop-tp-1.png` | the loo roll, state 1 |
| `assets/sprites/prop-tp-2.png` | the loo roll, state 2 |
| `assets/sprites/prop-poop-turd-0.png` | the classic bomb |
| `assets/sprites/prop-poop-swirl-0.png` | the swirled one |
| `assets/sprites/prop-poop-soft-0.png` | the soft one |
| `assets/sprites/prop-umb-ok.png` | the canopy — and not just a picture: its alpha *is* the 280-cell cover mask, so repainting it changes what protects |
| `assets/sprites/prop-umb-insideout.png` | the same canopy past 70 % destroyed: turned inside out, and no longer protective |
| `assets/sprites/prop-splat-0.png` | splat a death leaves on the ground, shape 0 |
| `assets/sprites/prop-splat-1.png` | splat, shape 1 |
| `assets/sprites/prop-splat-2.png` | splat, shape 2 |
| `assets/sprites/prop-splat-3.png` | splat, shape 3 |
| `assets/sprites/prop-fly-0.png` | the fly that circles a splat, wings up |
| `assets/sprites/prop-fly-1.png` | the same fly, wings down |
| `assets/sprites/prop-puff-0.png` | a fart puff, frame 0 |
| `assets/sprites/prop-puff-1.png` | a fart puff, frame 1 |
| `assets/sprites/prop-puff-2.png` | a fart puff, frame 2 |

## `assets/sfx` — nine recordings, and where they came from

All CC0 from freesound.org. They are trimmed, normalised and resampled, then
embedded in the built page as base64.

| File | What it is |
|---|---|
| `assets/sfx/manifest.json` | the provenance of all nine — id, author, page URL, sample rate, length — which is what lets `tools/extract-sfx.py` verify a decode |
| `assets/sfx/fart_pop.wav` | the short pop that marks each march step, pitched by how thick the formation is |
| `assets/sfx/fart_short.wav` | the small rip, and the first note of the wave-clear run |
| `assets/sfx/fart_mid.wav` | the middle rip, and the second note of that run |
| `assets/sfx/fart_long.wav` | the longest recording: the heavy rip, and the opening of BIG BERHA's explosion at 0.52 speed |
| `assets/sfx/fart_big.wav` | the deepest rip, and the second layer of that explosion |
| `assets/sfx/fart_wet.wav` | the wet one: the `wet` and `squelch` cues, plus the middle of the explosion |
| `assets/sfx/fart_double.wav` | the two-part rip: `mid` and `big` layers, and the explosion's third |
| `assets/sfx/fart_squeak.wav` | the squeak, run at 1.20 for the debris of the explosion |
| `assets/sfx/raspberry.wav` | the raspberry: the flutter layer at 0.72 in the explosion |

## `docs/img` — the pictures on the landing page

Captured by `tools/landing-shots.mjs`, which measures every frame before accepting
it. Stills are lossless WebP: measured pixel-identical to the PNG capture, and a
fifth lighter.

| File | What it is |
|---|---|
| `docs/img/play.gif` | five frames of the autopilot playing wave 1, looped |
| `docs/img/title.webp` | the title screen as a fresh load shows it |
| `docs/img/boom.webp` | BIG BERHA mid-disintegration, from `#boom` |

## `test` — three gates

| File | What it is |
|---|---|
| `test/fork-check.mjs` | the suite: 143 claims about the real game, driven over the DevTools protocol. `npm test` runs it against three builds, so 429 assertions cover the three ways media can reach the page |
| `test/fork-test.sh` | the shell gate: builds, runs `#selftest` `#stress` `#render` `#quit` `#boom` at four window sizes, scans the console for errors, checks the sprite files, then calls the suite against the shipped page and the served dev build |
| `test/recovery-drill.sh` | wrecks a copy of the tree on purpose: deletes every PNG and WAV under `dist/drill`, runs the two restore tools, and fails unless all 45 come back byte-identical and the suite passes against that copy |

## `tools` — 30 programs

The bundler, the review gates and the probes. The ones marked **gate** run in CI;
the rest exist so a claim about how something looks or behaves can be re-measured
instead of re-argued. All of them read `assinvaders.html` unless `PAGE=…` says
otherwise.

| File | What it is |
|---|---|
| `tools/arse-fit.mjs` | fit a sprite's silhouette to an anatomical width profile, against two targets: STANDARD, and the PLUMP this cast is built to |
| `tools/arse-mask.mjs` | each arse as ASCII — alpha for shape, luminance for shading — plus the measurements that decide whether it reads as a buttock: fill, hem, thigh, waist |
| `tools/audio-probe.mjs` | answers "why does this build make the sounds it makes?" from the live page, before and after one trusted click |
| `tools/audit.mjs` | **gate** — invariant audit: after every frame of minutes of autoplay, no NaN, `alive` honest, one death one life, nobody below the line, timers non-negative, arrays bounded |
| `tools/bake-sprites.mjs` | **gate** — writes, checks and accepts the 36 PNGs; `--check` fails on an unreviewed file and pixel-diffs the untouched ones against a fresh render |
| `tools/bundle.py` | **gate** — the bundler: Python standard library only, deterministic, `--dev`, `--sprites auto\|all\|edited\|none`, `--audio inline\|files` |
| `tools/demo-boot.mjs` | what a fresh load is doing at 0.6 s and 2.6 s — whether it is actually playing |
| `tools/extract-sfx.py` | the other half of the restore: reads the nine WAVs back out of the base64 inside a built page and checks each against the manifest's rate and length |
| `tools/face-probe.mjs` | the rank faces as numbers: brow and lash band heights, lower-face width at the sides and centre |
| `tools/face-sheet.mjs` | those faces into one contact sheet for side-by-side review |
| `tools/hip-probe.mjs` | a vertical scan classified row by row as ink, porcelain or other — where a body ends and the toilet begins |
| `tools/landing-shots.mjs` | the front-page pictures, captured from the canvas and measured before they are accepted |
| `tools/lint-scan.mjs` | **gate** — scope-aware static scan: a name declared twice in one scope, cross-module calls that do not resolve, record shapes that disagree, exports nothing uses |
| `tools/lives-probe.mjs` | every change of `G.lives` in a real run, beside the icon count actually painted in the HUD |
| `tools/manifest-check.mjs` | **gate** — keeps this file true to `git ls-files` |
| `tools/package-web.mjs` | **gate** — the distributable: `dist-web/ass-invaders-web/{index.html,HOWTO.txt,LICENSE.txt}` plus a zip, so the licence travels with the file |
| `tools/png-map.mjs` | reads a PNG back as numbers with no image input: bounding box, colour families, an ASCII map, ink per row and column |
| `tools/preview.mjs` | renders a proposed art change from a private copy of `src/` into `shots/`, so it can be looked at before it is allowed to land |
| `tools/sex-metrics.mjs` | the contour metrics for every arse — fill, widestAt, legGap, cleftRise, waist, hem, hip |
| `tools/shake-probe.mjs` | `G.shake` and `G.stink` frame by frame after a hit: the decay curve, not the first frame |
| `tools/skin-probe.mjs` | `SKIN.SPEC` read out of the running page, beside the tone split and dominant colours the shader actually produced for that kind |
| `tools/sprite-probe.mjs` | the sprite records the game is holding: canvas size, padding, supersample factor, world size |
| `tools/strain-probe.mjs` | the strain values and the straining flag, frame by frame, as a poop falls past a rank |
| `tools/thrower-ascii.mjs` | the thrower region as ASCII art, so a pose can be read in a terminal |
| `tools/thrower-map.mjs` | his geometry: `PLAYER_Y`, `GROUND`, `FIG_H`, and the pixel region his body occupies |
| `tools/thrower-profile.mjs` | his pixels beside the porcelain, row by row. The bug it caught: legs drawn *inside* the toilet |
| `tools/thrower-shot.mjs` | the thrower at idle, mid-swing and follow-through, into `shots/` |
| `tools/timer-trap.mjs` | twelve thousand stepped frames hunting a timer that goes negative |
| `tools/umbrella-probe.mjs` | umbrella cover cell by cell before and after a bomb, and at the edge of the canopy |
| `tools/verify-findings.mjs` | settles one question per browser eval, so a review finding is measured before it is fixed |

## Generated, and never tracked

These appear while you work and are safe to delete at any moment. Nothing in the
game reads them, and none of them belongs in a commit. They are written here
without backticks on purpose: in this file, a backticked first cell is a claim that
the file is tracked, and `tools/manifest-check.mjs` holds every such claim to
`git ls-files`.

| Directory | What lands there |
|---|---|
| dist/ | **scratch, not output.** `test/recovery-drill.sh` keeps its wrecked copy and its hashes under `dist/drill` and refuses any other target; anything else you put here is yours. It is not the build output the name usually implies — the shipped file is `assinvaders.html`, at the root |
| dist-web/ | **the distributable**: `ass-invaders-web/` with `index.html`, `HOWTO.txt` and `LICENSE.txt`, plus `ass-invaders-web.zip`. Written by `npm run package:web`, and `npm run test:packaged` runs the whole suite against it |
| shots/ | screenshots: `npm run shots`, `tools/preview.mjs`, `tools/face-sheet.mjs`, `tools/thrower-shot.mjs`, and the last step of `test/fork-check.mjs` |
| dev.html | the editable build — the same page with the art left as files in `assets/`. Written by `npm run build:dev` |
| node_modules/ | stays empty by design: the package has no dependencies |
