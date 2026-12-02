# Ass Invaders — the 1280×720 fork

A 256×320 pixel-art original rebuilt at HD: shaded 3D arses, procedurally baked
props, destructible umbrellas, and nine real CC0 farts placed in stereo. The
browser build is the only build — one file, one artifact, one way to play it.

**Status: playable and verified end to end.** It began as a desktop build of the
same joke — an Electron shell around a much smaller canvas — and that packaging was
retired when the project went web-only. Nothing here leans on it: this repository is
the web build, its assets, its tools and its tests, with no desktop shell anywhere.

## Web only, and what that removed

Desktop packaging bought nothing here: the game is a single HTML file that runs
from `file://`, and a browser is already on every machine it reaches. So out
went `electron/`, the installer icons in `build/`, `dist/` (765 MB of packaged
artifacts — the name outlived them and is now just gitignored scratch, not where
the shipped file lives),
`electron`/`electron-builder` as dependencies (the package now has **none**, so
a clone needs only Node and a Chromium), the pre-fork `starbastion.html` and its
whole test suite, and `IS_DESKTOP` / `global.close()` inside the game itself.

The one thing that had to be handled deliberately: **the test suite is this game's
own.** An earlier suite loaded the desktop build's page, so 93 green checks would
have said nothing about this one; `test/fork-check.mjs` boots this page and asserts
against this page.

## Build and run

```sh
npm run build           # src/ + assets/sfx/*.wav -> assinvaders.html (one file, 679 KB)
npm run build:dev       # the same page, PNGs read from assets/sprites/ instead of inlined
npm run dev             # build:dev, then serve it on http://127.0.0.1:8098/dev.html
npm run play            # the built file, in chromium
npm run test            # build, then the browser gate below
npm run package:web     # dist-web/ass-invaders-web/{index.html,HOWTO.txt} + a .zip, to copy elsewhere
```

There is no `start:fork` and no Electron window: the fork dropped the upstream
desktop shell, and a browser loading one HTML file is the delivery (recorded under
[Decisions taken](#decisions-taken)). Every command above is Python standard library
plus plain Node — `npm ci` has nothing to install.

## How it is put together

The shipped artefact is still one HTML file with no dependencies — the same
rule Star Bastion ships under — but it is assembled instead of hand-pasted, and
what it assembles is now code *and* media:

| source | into | what it is |
|---|---|---|
| [src/assets.js](src/assets.js) | `window.ASSETS` | one place that knows where a PNG or a WAV comes from: inlined base64 in the shipped page, sibling files in the dev page, `null` when a file is missing |
| [src/art.js](src/art.js) | `window.ART` | every prop, baked procedurally at 2× supersample |
| [src/skin.js](src/skin.js) | `window.SKIN` | the arses: PNG if the file is there, otherwise ellipsoid CSG, per-pixel normals, wrapped key light, subsurface terminator, occlusion in the cleft |
| [src/sfx.js](src/sfx.js) | `window.SFX` | synthesised fallback (flush, honk, blurp, fwip, splat, trombone) |
| [src/sfx2.js](src/sfx2.js) | `window.SFX2` | sample playback: rate/offset/cutoff/level randomised per shot, **plus stereo pan and distance roll-off** |
| [src/game.js](src/game.js) | `window.ASS` | the game: 1280×720 world, seeded simulation, state machine, autopilot, self-tests |
| [assets/sprites/*.png](assets/sprites/) | `window.ASSET_DATA` | the 15 arses, 20 props and the sky as files you can open and edit, inlined as base64 |
| [assets/sfx/*.wav](assets/sfx/) | `window.SFX_EMBED` | the nine CC0 recordings — base64-inlined in both builds; `--audio files` leaves them external and the page must be served |

[tools/bundle.py](tools/bundle.py) does that concatenation in dependency order,
with the Python standard library and nothing else. It builds two pages:

```
python3 tools/bundle.py             -> assinvaders.html   media inlined, runs from file://
python3 tools/bundle.py --dev       -> dev.html           media read from assets/, needs a server
```

The reason both exist is a browser rule: a `file://` page may not `fetch()` its
own folder, so anything the page reads as a sibling has to be served. The shipped
file therefore carries its media as base64 — `S2.load()` finds `SFX_EMBED` and
never fetches, and `ASSETS.image()` finds `ASSET_DATA` and never fetches. The dev
page drops both globals and reads `assets/sprites/*.png` and `assets/sfx/*.wav`
as ordinary files, which is what makes them editable: change a file, reload,
see it. The build is deterministic (sorted inputs, unwrapped base64, no
timestamps), so the same inputs give the same bytes and the same sha256.

### Which art wins, and what that costs

`SKIN.render()` looks for `assets/sprites/<kind>-f<frame>.png` first and shades
only when the file is not there; `ART.bake()` does the same for every prop, with
`prop-<name>.png`. That precedence is the whole point of keeping the art as files
— an edit has to be able to override the code — but it changes what "the source of
the art" means, so the repo holds both and records which one is authoritative:

* a file whose bytes still match what the shader draws is **generated** art, and
  `bake-sprites --check` diffs it pixel for pixel against a fresh render on every
  run;
* a file somebody edited is recorded `hand: true` by `--accept`, which only
  happens after a human has looked at it, and then the **fork suite** is the
  referee: it asserts what the pixels *do* — ≤64 flat tone bands, two eyes, a
  blink on the spread frame, a mouth wider than the crease, a waist narrower than
  the hem — which is exactly what a re-style has to keep. Replacing one arse's
  file with another's passes all of it; blanking one fails ten, by name.

Since a generated file buys nothing over the code that provably draws the same
pixels, `bundle.py --sprites auto` (the default) inlines only the PNGs that
*differ* from the drawing's output. Untouched art stays as code, and the shipped
page stays 679 KB while the 36 files on disk are 1.11 MB (inlining every one of
them costs 2.21 MB). The moment a file is hand-edited it goes into the page, and
the whole suite then runs against the edited pixels.

Blanking files is the test that the precedence is real, not decorative: blank
`peach-f0.png` and ten claims fail by name (`plump peach fill 0, hem 1, thigh 1`);
blank the toilet and the plunger-shot files and two more do (`the bowl still
reads below him 0`, `the thrown plunger points the way it travels  widest row at
0 of the height`). The sky is the instructive case. Replace `backdrop.png` with
solid white and the file is unmistakably in charge — the render selftest's dark
count falls from 596,358 px to 125,312 — and yet the whole suite passed, every
claim about legibility included. That is not a hole in the suite: ink here is measured *against the live backdrop*
(`ASS.inkAt` diffs the canvas against `ASS.backdrop()`), so a painted sky cannot
fake legibility, it only changes what legibility is measured against — and the
bodies in fact separate better on white than on blue (`every rank draws ink
0.825, 0.824, 0.801` against white, `0.79` or so against the original night). What
the claims insist on is relative: a body must still read against whatever is
behind it. The sky's palette is yours. And the honest boundary of the bitmap pipeline is that some
pixels should never be files: the thrower is a continuous pose, the stink haze
wobbles with the meter, debris is random per burst and shrinks, the danger line
scrolls, and the HUD is text in the visitor's font. The umbrella sits exactly on
the line — one PNG for the canopy, and the 280-cell damage mask sampled from that
file's alpha, so editing the art edits what protects.

## What the 1280×720 screen holds

```
y=0    ┌──────────────── HUD 76px: score / wave / lives / title ────────────────┐
y=80   │  8 × 3 arses, cell 115×112, step 24, drop 24 (width 917, x0 = 181)  │
       │  each arse 112x102; the front rank's bottom starts at y=406          │
y=507  │  INVADE_Y - the ranks stop here and you lose the life                │
y=531  │  the thrower's head - top of the hitbox, and it can be hit            │
y=537  │  4 umbrellas (120×99) at x = 200 / 470 / 810 / 1080, destructible    │
y=571  │  plunger-toilet (94×73), hitbox 78×62, with a man sitting on it       │
y=648  ├──────────────────────── ground line ─────────────────────────────────┤
y=720  └──────────────────────────────────────────────────────────────────────┘
```

**Why 8 × 3 and not 11 × 5.** This is geometry, not taste. Eleven columns of
84 px arses filled 90% of the width, so the formation only ever got **5 sideways
steps** before it had to drop — the march was a stutter, not a sweep. Five ranks
of 72 px ate the whole descent corridor. Eight columns of 112 px arses leaves
**315 px to march across (13 steps)** and **101 px to fall (4 drops)**, at 78%
more area per arse, and each one is big enough to see the anatomy in. The wall
is smaller; the arses are the point of the game.

The invasion line is a **wall, not a threshold**: `marchStep` refuses to drop
past it, so a sprite can never stack on top of another sprite — the closest an
arse gets to the toilet hitbox is 43–59 px of clear air.

The canvas backing store is `1280×720 × devicePixelRatio` (capped at 2) and CSS
scales the box, so the 16:9 shape holds from a 500 px phone to a 4K panel —
`#layout` asserts that at four window sizes.

## Nothing may kill you silently

There are exactly two ways to lose a life, and the run now says which one it
was: `killPlayer` tallies `G.deaths.poop` / `G.deaths.rush`, `#stress` publishes
`{poop=16 rush=0}`, and the word on screen differs — **GET SOME SOAP** for a
poop, **THEY REACHED YOU** for the ranks getting down. That tally is asserted
(`poopN + rushN === deaths`), and so is the price: **both causes cost exactly one
life**. The rule in one sentence: `G.lives` is the number of deaths still available
to you, and exactly the number of toilets the HUD draws. `killPlayer` clamps at
zero, so a negative count cannot exist rather than merely going unnoticed, and the
`dying` case ends the run on `G.lives <= 0` and nothing else — a rush costs one
life and the survivors go back to the top of the wave, the same recovery a poop
death already had. The audit refuses every alternative: lives outside
`[0, MAX_LIVES]`, `lives === 0` while still `playing`/`ready`/`waveclear`, or a
`gameover` with a life still in hand. Counted in ink, the LIVES row gives
0/1/2/3/4/5 icons for 0/1/2/3/4/5 lives.

The reason: eight of the autopilot's nineteen deaths under the old layout were
the ranks reaching the line, and from a chair that looks like nothing hit you at
all. So the rule is drawn as well as named — `dangerLine` paints a dashed line
at `INVADE_Y` that lights up as the ranks come within four drops of it. The
harness also pins the collision claim itself: a poop 220 px clear of the toilet
harms nobody, a poop on the bowl kills *and* its box really overlapped the
hitbox in that frame, and a death with nothing in the air is reported as `rush`.

## Paper, not skin: the cutout look

The photoreal renderer was chasing a moving target: at 84 px, a soft terminator
and a gradient are invisible, so three passes of "make it anatomically right"
still read as eggs. The Python animations solve this cheaply — they are **paper
cutouts**: flat colour, hard edges, a bold ink outline, pen hatching where a
painter would put a shadow. So `render()` in [src/skin.js](src/skin.js) now
quantises the same fitted surface into **three flat tones** with hard steps,
inks the creases, and inks the whole silhouette.

What each part of the pipeline means now:

- the **contour** is still fitted, because a cutout's outline is its whole
  identity — see the profile fit below;
- `band` picks one of three skin tones from the wrapped key light, so the flat
  zones sit where the light actually falls;
- `crease` inks the cleft and the gluteal fold; `rimv` inks the silhouette
  edge; `hatch` cuts parallel pen lines into the darkest zone.

The style is a claim the harness can fail: every skin renders in **15–16
luminance buckets** (a gradient would be in the hundreds) with **18–24% ink**
pixels — an outline and creases, but not a black blob. `tools/skin-probe.mjs`
prints the colour histogram when a sprite comes out wrong (it is how I found a
`mix(number, number)` bug that was painting every arse black).

BIG BERHA gets **paper wings**, cut from one sheet with a scalloped trailing
edge and two ink ribs, drawn *under* the body — the Python arses fly, and a
flying arse with no wings is just an arse. Its body keeps its proportions at 66%
of the sprite box and `SKIN.shape()` measures that inner box, so the wings
cannot distort the anatomy numbers.

### The contour fit

`tools/arse-fit.mjs` measures the baked silhouette's half-width at 25 heights
against a reference profile from standing rear-view proportions, plus the leg
gap below the fold. Width RMS **14.0% → 4.9%**, leg-gap RMS **36.7% → 8.4%**,
every class at 4.9–5.7%. Three geometry changes bought it:

- **the waist clip** — a convex blob cannot be narrow on top and wide at the hip
  at the same time (it flares too early), so the upper corners are subtracted,
  the same trick the leg gap uses. Waist is 0.70 of the widest row.
- **the hem** — the thigh tapers to 0.59 of the widest row instead of ending in
  a flat slab 34% too wide.
- **the knees** — the thigh tilt sign was backwards, so the legs splayed
  outward at the hem, which is the detail that reads as fake instantly.

`SKIN.shape()` publishes the numbers the anatomy checks assert: fill 0.754,
widest at 0.34 of the height, waist 0.70, hem 0.58, leg gap 14–35 px,
left/right balance ~1.04. For looking at a sprite without eyes,
`node tools/arse-mask.mjs [kind]` prints an ASCII map (alpha for shape,
luminance for shading).

One belief died measuring: I added a dark contact rim assuming skin vanishes
against a pale wall. The frame says the wall here is luminance **20–33** and the
body's own edge **91–108**, so the bodies already separate by 60–85 and the rim
light was doing that job — the edge shade measured as a *reduction*, so it is
out, and the harness asserts `|wall − edge| ≥ 25` on three ranks instead.
[src/skin.js](src/skin.js) has deliberately diverged from the ASCII prototype it
started from; the prototype is not part of this repository, and what is here has
been re-measured against the harness rather than against that file.

## They have faces now

The novelty **butt-head mask** settles it: put a face on the rear and the rear
stops being an arrangement of shapes and becomes a creature. It costs nothing in
geometry because the anatomy already had what a face needs —

| the mask | the fitted body |
|---|---|
| two eyes on the cheeks | the two cheek masses, widest at 0.34 of the height |
| the ridge down the middle | the gluteal cleft, already carved |
| a mouth at the bottom of it | the foot of the cleft, above the leg gap |

So `drawFace` in [src/skin.js](src/skin.js) puts an eye on each cheek, rides a
flat nose along the cleft, and straddles the mouth across the cleft's lower
end. Cutout rules as everywhere else: paper-white sclera, ink outline, ink
pupil, ink brows. The pupils sit *below* the eye centre, so the whole wall is
looking down at your toilet. Each rank has its own brows and mouth — raised
brows and a small `o` on the peach, angry brows and a smirk on the ruddy, flat
brows and gritted teeth on the trucker, heavy brows and a gape on BIG BERHA.

**The blink.** On the spread frame every eye on the wall squeezes shut. That is
the answer to "clenched vs spread: do you feel a beat?" — 24 arses blinking in
step is a beat you cannot miss.

Also measured, not asserted by eye: each eye is ~900–1100 pale pixels per side
and balanced within 25%; the ink run across the mouth is **2.6–3.3×** the run
across the crease, so the mouth is a mouth and not a smudge on the cleft; and
only **1–4%** of the eye area survives frame 1. The trucker's shorts went from
27% to 16% of the body height for one reason — an eye drawn across a waistband
breaks the read.

## Plumper, two sexes, and a face for shitting

**Plump is a different body, so it is a different fit.** The cheeks carry more
fat: wider *and* taller (`a = 0.302w`, `b = 0.42-0.44h`), the hip mass is
broader, the thigh thicker, and the waist clip gentler. That means the reference
profile the contour is fitted to had to change too, or the fit number would be
describing a body nobody drew. [tools/arse-fit.mjs](tools/arse-fit.mjs) now
carries both tables — `PROF` (an average rear view, thigh ≈ 54% of the widest
row) and `PLUMP` (thigh ≈ 62%) — and the cast is fitted to `PLUMP`:

| rank | fill | hem (thigh/widest) | width RMS vs PLUMP | leg-gap RMS |
|---|---|---|---|---|
| peach | 0.821 | 0.63 | 4.9% | 5.8% |
| gum | 0.822 | 0.62 | 4.8% | 8.2% |
| ruddy | 0.797 | 0.60 | 5.4% | 2.9% |
| trucker | 0.797 | 0.60 | 5.2% | 2.9% |

The fill ratio went **0.754 → 0.82**, and the thigh at the hem from ~0.59 to
**0.60-0.63**, which is the actual plumpness claim; the harness fails below
0.78 / 0.58.

**Male and female, from behind, is the pelvis.** `SPEC[kind].sex` drives the
geometry: the female hip mass sits lower (greater trochanter, not iliac crest)
and broader, the thighs are set wider apart and angle in to a nearer knee, the
gluteal fold is shallow because fat buries it, and the sacral dimples are soft.
The male hip is narrower and higher, the thigh more vertical and more muscular,
the fold a real groove, the cleft and dimples cut harder. Measured off the live
sprites: hem **0.625 vs 0.600**, waist **0.685 vs 0.700**, fill **0.821 vs
0.797**, widest row at **0.25 vs 0.31** of the height. The cast is peach (f),
gum (f), ruddy (m), trucker (m), BIG BERHA (f).

The *faces* are sexed too — arched brows, lashes and lips on the women; flat or
heavy brows, a gritted or grinning mouth and a stippled five o'clock shadow on
the men — and `SKIN.faceStyle(kind)` is exposed so the harness can assert the
renderer is actually being told two different things. What I could **not**
measure honestly is the difference in the pixels: at 112 px a 420-dot stipple
and a bold outline both just read as ink, and every tone or speck band I tried
was dominated by the lips, the hem shadow or the other rank's brows. So that
claim is structural plus a look at `shots/fork-face.png`, not a number. (One
real bug fell out of the attempt: the stubble block sat *above* the `var my`
declaration it draws against, so for its whole life it had painted nothing.)

**They grimace when they drop a poop.** `STRAIN = 0.62` s: the arse that
spawned the last bomb holds frame 2 — eyes screwed shut with crow's feet, brows
down and in, a wide box of clenched teeth — and the body itself squeezes wider.
It is also a tell across the field: the one that just shit at you is the one
pulling a face. Measured: fill **+0.012 to +0.017** on every rank, the eye
whites go from **2076 to 0** pale pixels, the clenched mouth goes from **0 to
396** pale paper-tooth pixels, exactly **one** arse strains per dropped bomb,
and after 0.62 s none are left.

## Clearing an invasion pays an extra flush

Getting a whole wave down the bowl is the long part of a run, and it used to pay
nothing but score — a clean run still ended on the same three toilets it started
with. `waveCleared()` now hands back a life, with a horn from the sample set
(`S1.honk`, not the synth) and a green `EXTRA FLUSH!` under the wave banner.

The cap is a design decision, not a tidiness one: `MAX_LIVES = 5`. Uncapped, the
last waves turn into a slog where nothing can touch you, and the HUD draws one
toilet icon per life on a single line, so five is also what the row is laid out
for (the icons end at x = 450 of 1280). Past the cap the clear still pays —
`FULL UP — +150` through `addScore`, so the high score sees it.

Measured: lives **3 -> 4** on the first clear with `EXTRA FLUSH!` in the word
queue; the wave still restarts properly afterwards (**wave 2, all 24 back up the
scale**, the reward does not skip a beat); at the cap lives stay at **5** and the
score gains **150**; and the extra life genuinely absorbs a death — cleared to 2
lives, then a poop on the head takes it to **1** and the state goes `ready`, not
`gameover`. The stress invariant moved from `lives <= LIFE_START` to
`lives <= MAX_LIVES`, which is the honest version of the same rule.

What it does to a run: the autopilot's stress score goes **445 -> 1085** on the
same 18 deaths, because surviving is what lets the kills happen. It is not
easier to avoid dying; it is easier to survive dying, which is a different feel
and worth a play-test verdict.

## The man on the toilet

There is a fellow sitting on the player's toilet, and he is the one throwing
the plungers: singlet, the back of a head, two ears, an arm that loads behind
him and comes straight over the top when you fire. `FIG_H = 40` is how far he
rises above the bowl, and the hitbox **grows with him** (`playerBox` starts at
`PLAYER_Y - FIG_H`) — a poop on his head counts. Drawing a figure and letting
poop pass through him would be the rubber-player lie, and it is the reason the
invasion line moved up to `PLAYER_Y - FIG_H - 24`, which costs the descent one
drop of corridor. That trade is deliberate: you can see what can be hit.

He is drawn *before* the bowl, which is what makes him sitting in it, and
`G.throwT` drives one arm swing over `THROW_T = 0.34 s` — loaded behind, up
over the head at release, follow-through back down — with the plunger he is
about to use visible only while the arm is loading. The shot spawns at
`PLAYER_Y - FIG_H - 12`, at the top of his reach, not off the porcelain.

Harness claims: the head box is 84% ink; **640 pixels change** in the arm box
between the loaded arm and the idle arm; the plunger leaves above the head
line; and a poop placed at head height really does end the run.

## Mechanics carried over from Star Bastion

Seeded LCG so a run is reproducible; the ready / playing / paused / dying /
waveclear / gameover / quit state machine; the marching grid with the classic
squeeze (0.55 s per step at full strength, 0.18 s with four left); only the
front rank lets go; a TP stream that can cut an incoming poop in half; a high
score in `localStorage` (`assinvaders.high`); the four-way key matching (code,
name, self-naming keys, legacy keyCode) that took the arrow-key reports on
AZERTY, xrdp and IMEs; and the same `#selftest` / `#stress` / `#render` /
`#layout` / `#probe` / `#demo` / `#quit` hash modes publishing their verdict in
`document.title`.

**Cover is the interesting change.** Star Bastion's bunkers were 12×7 blocks.
An umbrella here is a cloth grid sampled from the baked sprite: a blast clears
the cells inside its radius and the holes are drawn by clipping the sprite cell
by cell, so artwork erodes instead of blocks. Past 70 % gone the canopy turns
inside out and stops protecting. Sampling means reading the sprite's pixels back,
which a *tainted* canvas refuses — and a dev build opened from `file://` has one,
because its PNGs arrive as images off disk. `alphaOf()` catches that and asks
`ART.redraw()` for the same canopy drawn by code; measured the same either way,
114 of 280 cells live.

Two invariants are what make it cover rather than scenery. The canopy has to clear
his head: hung at `GROUND - h - 12` its cloth top sat at y 537 while the thrower's
head top is `PLAYER_Y - FIG_H` = 531, so he stood under an umbrella with his skull
through the roof. And `updateBombs` has to ask the canopy **before** the player: a
hit on the player `continue`s, so testing the player first meant the protection
lost a race it never had to run.

## What is new here

- **Stereo farts.** Every fart carries `pan` (across the field) and `near`
  (0.25…1), which drops the level *and* rolls off the top with height, so a rip
  from the back rank is heard from the back rank.
- **One bus, eleven voices.** The synthesiser and the sample player share a
  single `AudioContext` — the synth's master gain feeds the sample player's
  compressor (`-16 dB`, ratio 5, 4 ms attack, makeup 1.28) rather than running a
  private second graph. A mass rip ducks instead of clipping, and a twelfth
  simultaneous voice is simply refused, so a full stage of arses sounds like a
  stage and not one long buzz.
- **The march is the formation.** Each step is a real `fart_pop`, pitched down
  while it is 55 strong and climbing as it thins, panned to where the ranks
  actually stand — the classic four-note heartbeat, with lips instead of an
  oscillator. Clearing a wave runs a rising four-sample run with the synth
  flush underneath: the sample palette has no water in it, so that is the one
  place the synthesiser still earns its keep.
- **BIG BERHA** on every 5th wave: the flyby is the boss arse (party hat,
  sunglasses) worth 500 instead of the golden toilet.
- **She comes apart when shot.** Her sprite is cut on a jittered 7×5 grid into 35
  fragments of her own pixels, and six loo rolls — existing props — ride the blast
  with her; the code contributes throw, spin, gravity, one bounce and a fade, plus
  a flash, a hard shake and 3.4 s of stink. The sound is a cue of its own in both
  engines: `SFX2.kaboom` staggers six of the nine recordings against the context
  clock (a 1.7 s boom run down to 0.52 speed, up to a squeak at 1.2 for the debris),
  and `SFX.kaboom` builds the same shape from oscillators for a page without the
  bank. Spectacle only — lives, ranks, bombs and umbrella cover are untouched, and
  a claim holds that line, because an explosion that also cleared ranks would make
  wave 5s quietly easier and nobody would notice for a month.
- **The shot reads as a throw.** The projectile is a plunger — rubber bell
  leading, wooden handle trailing, two dead-straight ink speed lines — not a loo
  roll trailing a ribbon that wobbled sideways while the roll flew upwards.
  `ART.plunger` is the toilet's own plunger, cup down in the bowl, and it stays
  that way; `ART.plungerShot()` is the same prop turned the way it travels. Its
  silhouette is measured rather than eyeballed: widest row at 0.35 of the height,
  top half carrying 1.76× the ink of the bottom.
- **The autopilot dodges.** It steps out of a falling poop rather than standing
  in it and hoping, which is what makes `#demo` and the stress run watchable.
- A wave ends when the last arse dies, however it died.

## Verification

`npm run test` → build, five in-page modes, four layout sizes, a console
scan, then [test/fork-check.mjs](test/fork-check.mjs) — 143 claims over CDP,
against three builds: the shipped page, the dev build with the recordings inline,
and the dev build fetching them as files over http. 429 assertions per run.

- all nine samples decode, whether they ride inside the page (`file://` included)
  or are fetched as `.wav` files by `--audio files`
- one context and one compressor bus for synth and samples alike; a 30-fart
  flood peaks at the 11-voice budget; the march cue and the wave fanfare come
  back as recordings, and muting the samples puts the synthesiser back in the
  breach (0 synth cues with samples, 7 without)
- each arse class: 19 200–54 423 ink px, 196–236 distinct tones
- ink coverage on the live canvas: toilet, umbrellas and every rank all paint
- a blast punches 49 of 126 cloth cells; a spent umbrella inverts and stops blocking
- the ranks march and squeeze; the autopilot clears all 55 in ~15 s
- the flyby arrives on the 14th shot; BERHA on wave 5; the high score persists

Screenshots land in `shots/fork-{title,play,berha,demo}.png` (that folder is gitignored).

## Decisions taken

These were open questions in the prototype notes; they are settled here so the
history does not have to be dug up.

1. **Screen: 1280×720.** 16:9 matches every laptop, and the canvas is DPR-aware
   so it stays crisp on a retina screen and letterboxes in a short window.
2. **Ranks.** The wall is 8×3 — peach, gum and denim trucker — not the 11×5 of
   the original; the extra room goes into the arse size, not the count. BIG BERHA
   is reserved for the flyby rather than appearing as a row.
3. **Poops are dropped only** — no slip-on piles yet, that stays a stretch goal.
4. **Name: Ass Invaders**, high-score key `assinvaders.high`, package name
   `assinvaders`. Nothing in the build says `starbastion` any more.
5. **The recordings ride inside the page, in both builds.** Nine CC0 recordings
   from freesound.org — id, author, page and sample rate of each live in
   [assets/sfx/manifest.json](assets/sfx/manifest.json) — trimmed to their loudest
   window, normalised, resampled (16 kHz rumbly, 22 kHz wet). They are
   base64-inlined by `bundle.py` even in the dev build, a deliberate exception to
   the external-assets rule: a `file://` page may not `fetch()` its own folder while
   `<img>` of that same folder works, so an external bank left a double-clicked
   `dev.html` looking perfect and losing only the farts — heard as "some sounds are
   missing", with nothing on screen to explain it. `--audio files` externalises them
   again and then the page must be served, and `test/fork-test.sh` runs the CDP suite
   against both so the fetch path cannot rot. Measured side by side: 9/9 names land
   inline, 9/9 over http with `--audio files`, and the bar under the canvas states
   which (`9 CC0 recordings in the page` / `… from assets/sfx/` /
   `samples unavailable — synthesis`). [`tools/audio-probe.mjs`](tools/audio-probe.mjs)
   reads the whole audio state out of the live page. Every other cue — plunger,
   flush, UI — is synthesised from code and sounds identical either way, which is
   exactly why a missing bank reads as missing sounds rather than a broken game.
    They are also the only assets that cannot be re-drawn, which is why
    [`tools/extract-sfx.py`](tools/extract-sfx.py) exists: it reads the nine files
    back out of the shipped page and checks each against the manifest's sample rate
    and length. Deleting every PNG and WAV in a copy of the tree and running the
    two tools brings back 45 of 45 files byte-identical, and the suite passes
    against that copy.
6. **Delivery is a browser.** No Electron shell, no installers: Pages from CI,
   or the zip in `dist-web/`.


## Known limits

Stated plainly, because a stranger will find them otherwise:

- **Difficulty has never been judged by a human.** The stress run has the
  autopilot die 15 times across three waves, which is either the intended curve or
  a bomb rate that is too high at 1280×720. Only playing it can say which, so the
  numbers should not move before somebody does.
- **GitHub Pages needs one click.** The workflow builds the page and calls
  `actions/deploy-pages`, but the repository still has to be told: Settings →
  Pages → Source: **GitHub Actions**.
- **The keyboard is asserted inside the page, not from the operating system.**
  The X11, wine and CDP keystroke drivers left with the desktop builds, so the
  suite proves that a dispatched `KeyboardEvent` moves the game — not that a
  hardware arrow key reaches it. `#probe` is the hook an external driver would use
  to close that gap.
- **The bodies do not scale.** `SKIN.SPEC` is a fixed size and only the props
  scale, so going meaningfully wider than 1280 means scaling both together.
- **The life icon is the loo-roll prop** (`A.tp`), not a toilet. The row draws
  exactly `G.lives` icons, which is honest, but at 4 and 5 lives it repeats frames
  of the same 3-frame prop, so a full row reads as *more of the same* rather than
  as a big number.
