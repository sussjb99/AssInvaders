# Ass Invaders

**Twenty-four arses march down a 1280×720 field. You have a plunger-toilet, four
umbrellas that genuinely get shredded by what falls on them, and on every fifth
wave a boss who comes apart into her own pixels when you hit her.**

**The joke is deliberate.** Flatulence, arses, and a man on a toilet defending
himself with a plunger — a crude gag, built with a great deal of un-ironic care: a
software skin shader, nine real CC0 recordings placed in stereo, and 429
assertions about how the whole thing behaves.

![The autopilot playing wave 1](docs/img/play.gif)

[![build](https://github.com/sussjb99/AssInvaders/actions/workflows/web.yml/badge.svg)](https://github.com/sussjb99/AssInvaders/actions/workflows/web.yml)
![licence GPL-3.0-only](https://img.shields.io/badge/licence-GPL--3.0--only-blue)
![no runtime dependencies](https://img.shields.io/badge/runtime%20dependencies-none-brightgreen)
![one HTML file](https://img.shields.io/badge/the%20game-one%20HTML%20file-orange)

## Play it

| | |
|---|---|
| **In the browser** | <https://sussjb99.github.io/AssInvaders/> — nothing to install |
| **On your machine** | grab [`assinvaders.html`](assinvaders.html) — the **Raw** button on that file, or Code → Download ZIP — and double-click it |
| **From a terminal** | `git clone https://github.com/sussjb99/AssInvaders.git && cd AssInvaders && npm run play` |

That one file **is** the game: 679 KB with the sprites, the sky and nine real fart
recordings already inside it. No server, no build step, no internet after
download, no dependency to install. It runs from `file://` and scales itself to
whatever window you give it. Any desktop browser will do — Chrome, Chromium,
Edge, Firefox or Safari.

*(The hosted link needs one setting the first time the site is built: repository
Settings → Pages → **Source: GitHub Actions**. Until that switch is made, download
the file — it is the same game.)*

**Click once before you expect to hear anything.** Browsers will not let a fresh
page make a sound until you have interacted with it. The strip under the board
says what the page is actually using: *9 CC0 recordings in the page*, or — if the
samples could not load — *samples unavailable — synthesis*, in which case the
farts are built from oscillators instead and everything still plays.

## How it plays

| Action | Input |
|---|---|
| Steer | `←` `→` or `A` `D`, or drag the field, or the on-screen pad |
| Throw a plunger | `SPACE`, `↑`, or tap / click — one is in the air at a time |
| Group fart | `G` — the whole formation lets one go at once |
| Pause | `P` or the pause button; a pause is a still frame, so the flyby and the combo window hold too |
| New run / quit | `R`, or `Q` / `Esc` (a browser tab cannot close itself) |
| Mute | `M` or the sound button; the choice is remembered |

- **Two ways to die, and the HUD is the ledger.** A poop that lands on the toilet
  — or on the man sitting on it, whose hitbox grows with him — takes a life, and
  so does the formation reaching the dashed line. `GET SOME SOAP` and
  `THEY REACHED YOU` say which. The LIVES row draws exactly as many toilets as you
  have deaths left, so it never sits at zero while you are still playing.
- **The umbrellas are cloth, not blockers.** Each canopy is a grid of 280 cells
  sampled from the artwork; a blast clears the cells inside its radius and the
  holes are drawn by clipping the sprite, so cover erodes instead of vanishing.
  Past 70 % gone it turns inside out and stops protecting you.
- **The ranks squeeze faster as they thin** — 0.55 s per step at 24 strong, 0.18 s
  with four left — and every step is a real fart, pitched down while the formation
  is large and panned to wherever the arses actually are.
- **Clearing an invasion pays an extra flush** (up to five lives on the HUD), and
  every fifth wave brings **BIG BERHA**: a party hat, sunglasses, 500 points, and
  a death worth watching.
- Your best run is kept locally (`localStorage`, key `assinvaders.high`).

## What you are looking at

| | |
|---|---|
| ![The title screen](docs/img/title.webp) | ![BIG BERHA coming apart](docs/img/boom.webp) |
| The title screen, as a fresh load shows it | BERHA mid-disintegration: 35 fragments of her own sprite, plus six loo rolls |

The bodies are not pre-baked 3D renders sitting in a folder. [`src/skin.js`](src/skin.js)
is a small software skin shader — ellipsoid CSG, per-pixel normals, a wrapped key
light, subsurface scattering at the terminator, ambient occlusion in the crease —
that draws each body out of a height field and then inks it like a paper cutout,
so it reads as flat cartoon art rather than as a render. Fifteen bodies are also
written out as ordinary PNGs in [`assets/sprites/`](assets/sprites/), and the game
**prefers those files** when they are present: that is what you edit in an image
editor, what a pull request can show, and what the bundler folds back into the
single page.

She comes apart on a jittered 7×5 grid, and the debris is **her own pixels** — the
code contributes throw, spin, gravity, one bounce and a fade, plus a flash, a hard
shake and three seconds of stink. To see it without playing to wave 5, open
[`assinvaders.html#boom`](assinvaders.html) and click once: the boss arrives, is
shot by the game's own collision code, and reassembles every few seconds.

## Want to build it or change it

You need **Node 22 or newer**, **Python 3**, and a **Chromium-family browser**.
There is nothing to `npm install` — the package has **no dependencies at all**:
the bundler is Python standard library, the test harnesses are plain Node driving
the DevTools protocol, and Chromium is the only external program.

```bash
bash setup.sh --check    # verifies those three and tells you what is missing
npm run build            # src + assets -> assinvaders.html, one file
npm test                 # 143 claims about the real game, three builds = 429 assertions
npm run dev              # the editable build, served at http://127.0.0.1:8098/dev.html
```

[`CONTRIBUTING.md`](CONTRIBUTING.md) covers the rest: how the asset model works,
how to repaint a sprite and have CI accept it, the in-page test modes, what is
checked where, and how the branches and deployment are arranged.
[`ASSINVADERS.md`](ASSINVADERS.md) is the design document — why it is put together
this way, what the numbers mean, and a plain list of **known limits**.

## What is in here

| Path | What it is |
|---|---|
| [`assinvaders.html`](assinvaders.html) | the game as shipped — one file, 679 KB, everything inside |
| [`src/`](src/) | six modules: the skin shader, the prop art, the game, and two sound engines (synthesised and sample-based) sharing one audio bus |
| [`assets/sprites/`](assets/sprites/) | 36 PNGs the game prefers over the code that draws them — 15 bodies, 20 props, one sky — and a manifest saying which are still the generated pixels |
| [`assets/sfx/`](assets/sfx/) | nine CC0 fart recordings, each with its id, author, page and sample rate recorded in a manifest |
| [`tools/`](tools/) | the Python bundler, the art bake-and-review tool, the audio extractor, an invariant audit, a static scan, and the probes behind every measurement in the docs |
| [`test/`](test/) | the browser suite, the mode and layout shell gate, and a drill that deletes the media and proves it comes back byte-identical |
| [`docs/img/`](docs/img/) | the pictures on this page, captured by `node tools/landing-shots.mjs` |
| [`MANIFEST.md`](MANIFEST.md) | every tracked file in the repository, named and described — and checked against `git ls-files` by CI, so the list cannot rot |

Nothing here needs a build to play, and nothing generated is part of the
repository: the editable `dev.html`, the `dist-web/` distributable, screenshots in
`shots/` and scratch in `dist/` are each explained at the end of
[MANIFEST.md](MANIFEST.md).

## Provenance and licence

- The game code, the shading, the prop art and the sound engine are written for
  this project. It is a **fork of Star Bastion**, an earlier desktop build of the
  same joke by the same author, and that build is not part of what is published
  here: what survives is mechanics and harness lineage, listed in
  [ASSINVADERS.md](ASSINVADERS.md). The upstream carried a GPL-3 licence, which this
  project keeps, and nothing in the built page carries the upstream name.
- The nine fart recordings are **CC0** from freesound.org; the id, author, page
  and sample rate of each are in
  [`assets/sfx/manifest.json`](assets/sfx/manifest.json). They are trimmed,
  normalised and resampled, then embedded in the shipped file as base64.
- The PNGs in `assets/sprites/` are **not** third-party art: they are the output of
  the GPL shading code, recorded as files so they can be reviewed and edited, and
  the manifest records for each one whether it is still the generated pixels or
  hand art somebody accepted. Either way they are GPL-3 like the code that made
  them.
- **"Space Invaders" is a trademark of its owner.** This game is not affiliated
  with, endorsed by, or licensed by them; *space-invaders-style* describes the
  genre, the way "tower defence" does.
- The game is **GPL-3.0-only**: the full text is in [`LICENSE.txt`](LICENSE.txt),
  `package.json` says the same, every module in `src/` names it in its header, the
  built page carries the notice in `<head>`, and `npm run package:web` copies
  `LICENSE.txt` into the distributable folder so the licence travels with the zip.
- **What that does not cover:** what is published here is one commit holding this
  game and nothing else. The earlier 256×320 desktop build it grew out of is not
  published, and its own provenance has never been verified — GPL-3 on this code
  says nothing about that one.
