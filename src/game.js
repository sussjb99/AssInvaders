/* =====================================================================
   ASS INVADERS — the game (1280x720)
   GPL-3.0-only — SPDX: GPL-3.0-only, full text in LICENSE.txt
   Copyright (C) 2026 sussjb99 — absolutely no warranty; see LICENSE.txt
   ---------------------------------------------------------------------
   The Star Bastion machinery — a seeded, pure simulation, five ranks
   marching down, destructible cover, a mystery flyby, lives, waves, a
   high score and a state machine you can drive headless — wearing the
   Ass Invaders skin: shaded 3D arses (SKIN), procedurally baked props
   (ART) and real CC0 farts placed in stereo (SFX2).

   Coordinates are plain floats in a fixed 1280x720 world. The renderer
   draws into that space at devicePixelRatio, and CSS scales the box, so
   the same numbers work on a laptop, a phone and a 4K panel.

   simulate(dt) advances state; render() only reads it. That is what lets
   #selftest / #stress run the whole game in a headless browser, and the
   results are published in document.title the same way Star Bastion
   publishes them, so the shell harnesses read them the same way.

   State shape (G):
     state  : title | ready | playing | paused | dying | waveclear | gameover | quit
     score, high, lives, wave, timer
     px                       the toilet's centre x
     shots[]  bombs[]        projectiles
     inv[]                    {alive, row, col, x, y, t(class), j(jiggle phase)}
     umb[]                    the destructible umbrellas (cloth cell grid)
     my                       the mystery flyby (golden toilet / BIG BERHA)
     words[] splats[]        visual-only litter and word popups
   ===================================================================== */
(function (global) {
'use strict';

var A = global.ART, SK = global.SKIN, S1 = global.SFX, S2 = global.SFX2;

/* ------------------------------------------------------------ 1. constants */
var W = 1280, H = 720;
var HUD_H = 76;                              /* score / wave / lives strip  */
var GROUND = 648;                            /* the line they want to reach */
var PT = HUD_H, SIDE = 24;

var COLS = 8, ROWS = 3, TOTAL = COLS * ROWS;
/* Fewer, bigger arses - and that is a geometry decision, not a taste one.
   Eleven columns of 84 px arses filled 90% of the width, so the formation
   only ever got 5 sideways steps before a drop; and five ranks of 72 px ate
   the whole descent corridor. Eight columns of 112 px arses leaves 315 px to
   march across (13 steps) and 121 px to drop (5 drops), at 78% more area per
   arse. The wall is smaller and each one is legible. */
var CELL_W = 115, CELL_H = 112;
var STEP_X = 24, DROP_Y = 24;
var GRID_Y0 = 80;                            /* 80 + 2*112 + 102 = 386 top of the grid,
                                                front rank's bottom at 406 */
var WAVE_DROP = 8;                           /* each wave starts lower (max 4 steps) */
var ROW_CLASS = ['peach', 'ruddy', 'trucker'];

var ROW_SCORE = [30, 20, 10];                /* by rank, top row dearer */

var PLAYER_SPEED = 420;
var PLAYER_BOX_W = 78, PLAYER_BOX_H = 62;    /* the hitbox, narrower than the art */
var PLAYER_Y = GROUND - 77;                  /* top of the toilet's hitbox  */

/* There is a man sitting on the toilet now, and he is the one throwing the
   plungers. FIG_H is how far his head and shoulders rise above the bowl, and
   the hitbox reaches up with him: a poop that lands on his head counts, which
   is the only honest way to draw a figure and not let him be made of rubber.
   That is what the descent corridor pays for - INVADE_Y is now his hat line,
   not the cistern's. */
var FIG_H = 40;
var THROW_T = 0.34;                          /* one arm swing, in seconds */

/* the ranks stop short of the toilet: a sprite stacked on a sprite reads as
   one mess, and a death you cannot see looks like a bug. The front rank's
   bottom starts at y=406 and the wall is 101 px above it - four drops - and
   marchStep refuses to drop them past it. */
var INVADE_Y = PLAYER_Y - FIG_H - 24;

var MAX_SHOTS = 3, SHOT_SPEED = 700;
var MAX_BOMBS = 6;
/* A face grimaces when it shits. The arse that dropped the last poop holds a
   strained face for STRAIN seconds - eyes screwed shut with crow's feet, brows
   down and in, teeth clenched - which also tells you, at a glance across the
   field, which one of them just let go. */
var STRAIN = 0.62;

var UMB_X = [200, 470, 810, 1080];
/* The canopy used to top out at y=537, which after the thrower went in is BELOW
   his head (PLAYER_Y - FIG_H = 531): he stood under an umbrella with his skull
   above the cloth. Raised - taller umbrella, not a floating one; the stand is
   drawn down to the floor in drawUmbrella. */
var UMB_RISE = 30;
var UMB_COLS = 20, UMB_ROWS = 14;            /* cloth cells punched by a blast */
var UMB_INVERT_AT = 0.70;                    /* this much gone and it flips */

var MYSTERY_EVERY = 14;                      /* shots between flybys */
var MYSTERY_SPEED = 150;
var MYSTERY_Y = PT + 12;
var MYSTERY_BONUS = [50, 100, 50, 300, 100, 50, 100];
var BERHA_EVERY = 5;                         /* BIG BERHA on every 5th wave */
var BERHA_BONUS = 500;

/* ONE DEATH, ONE LIFE, WHOEVER DEALT IT. A poop on the head and the whole
   formation on top of you are the same event in the life economy: both take
   one. The old rule let a rush spend the entire run whatever the counter said,
   which made the LIVES row a decoration rather than a readout.
   G.lives is exactly the number of deaths still available to you, and exactly
   the number of toilets the HUD draws, so `lives === 0` means the run is over -
   never a playable state with an empty row. */
var LIFE_START = 3;
/* A CLEARED INVASION PAYS A LIFE. Getting a whole wave down the bowl is the
   long part of a run and it used to pay nothing but score, so a long clean run
   still ended on the same three toilets it started with. Capped: five flushes
   is the most the HUD is laid out for and an uncapped run turns the last waves
   into a slog where nothing can touch you. Past the cap the clear still pays,
   in points. */
var MAX_LIVES = 5;
var T_READY = 2.0, T_DYING = 1.6, T_WAVE = 2.2;
var DT = 1 / 60;

/* --------------------------------------------------------------- 2. utils */
/* Seeded LCG: the game and the tests get reproducible arse behaviour
   without needing a random seed from anywhere. */
function makeRng(seed) {
  var s = (seed >>> 0) || 1;
  return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
var rng = makeRng(0x5eed);
function seedRng(n) { rng = makeRng(n); }
function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
function overlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/* the arse sprites are a fixed size (SKIN.SPEC); only the props scale with
   the world. Bump both together if this ever goes wider than 1280. */
A.setScale(2.6);
function buttSprite(kind, frame) { return SK.render(kind, frame); }

/* The shading is memoized per (kind, frame), but nothing paid for it early, so
   the cost landed in whichever frame first needed a sprite: measured on the
   shipped file, 65-210 ms the first time an arse strains (i.e. the first poop
   that falls) and 260-292 ms the instant BIG BERHA debuts. A 1.75 s bill spread
   over a run as four to eighteen dropped frames in the middle of a dive.
   So bake it here instead: one sprite per idle frame while the player is on the
   title or in READY, cheapest kinds first and the boss last, which moves the
   single unavoidable hitch to a moment when nothing is being dodged. If a
   player fires before this finishes, the rest just falls back to lazy. */
var warmQueue = null;
function warmSprites() {
  if (warmQueue === null) {
    /* small bodies first: the boss is 240x196 and costs more than a whole rank */
    var kinds = SK.skinKinds().sort(function (a, b) {
      return (SK.SPEC[a].w * SK.SPEC[a].h) - (SK.SPEC[b].w * SK.SPEC[b].h);
    });
    warmQueue = [];
    for (var i = 0; i < kinds.length; i++)
      for (var f = 0; f < SK.FRAMES.length; f++) warmQueue.push([kinds[i], SK.FRAMES[f]]);
  }
  if (!warmQueue.length) return true;
  var one = warmQueue.shift();
  SK.render(one[0], one[1]);
  return false;
}

/* ---------------------------------------------------------- 3. game state */
var G = {
  state: 'title', time: 0, tick: 0, timer: 0,
  score: 0, high: 0, lives: LIFE_START, wave: 1,
  px: W / 2, keyL: false, keyR: false,
  shots: [], bombs: [], inv: [], umb: [], splats: [], words: [], parts: [],
  combo: 0, comboT: 0,
  gx: 0, gy: GRID_Y0, gdir: 1, stepT: 0, beat: 0, frame: 0, invaded: false, alive: TOTAL,
  deaths: { poop: 0, rush: 0 }, deathWhy: '', killer: null, throwT: 0,
  shotsFired: 0, shotsKilled: 0, lastMysteryAt: -999,
  my: { on: false, kind: 'toilet', x: -160, y: MYSTERY_Y, dir: 1, bonus: 0 },
  deathProg: 0, quitMsg: false, demo: false, muted: false,
  noBombs: false, noMarch: false, invasion: false, keysSeen: 0, probe: false,
  stink: 0, shake: 0,
  flash: 0, shards: []                  /* BIG BERHA's disintegration, see below */
};

function stepInterval() {
  /* the classic squeeze: the fewer arses left, the faster the march */
  var frac = TOTAL ? G.alive / TOTAL : 0;
  return clamp(0.15 + 0.40 * frac, 0.15, 0.55);
}
function bombSpeed() { return Math.min(420, 210 + 18 * (G.wave - 1)); }
function bombRate() { return clamp(1.15 - 0.09 * (G.wave - 1) - 0.55 * (1 - G.alive / TOTAL), 0.22, 1.15); }

/* where an arse is on screen: x centre, y bottom, and the sprite size */
function extentOf(o) {
  var s = buttSprite(o.t, 0);
  return { x: o.x, y: o.y, w: s.w, h: s.h, cx: o.x + s.w / 2, bottom: o.y + s.h };
}

function newWave() {
  G.inv = [];
  var top = GRID_Y0 + Math.min(4, G.wave - 1) * WAVE_DROP;
  G.gy = top; G.gdir = 1; G.stepT = 0; G.beat = 0; G.frame = 0; G.invaded = false;
  var gridW = (COLS - 1) * CELL_W + SK.SPEC.trucker.w;
  G.gx = Math.round((W - gridW) / 2);
  for (var r = 0; r < ROWS; r++) {
    for (var c = 0; c < COLS; c++) {
      var kind = ROW_CLASS[r];
      if (r === 0 && G.wave >= 2 && (c % 2 === 1)) kind = 'gum';
      var maxHp = (kind === 'trucker' && G.wave >= 2) ? 2 : 1;
      G.inv.push({ alive: true, row: r, col: c, t: kind, hp: maxHp, maxHp: maxHp, hitFlash: 0,
                   x: G.gx + c * CELL_W, y: top + r * CELL_H, j: rng() * 6 });
    }
  }
  G.alive = TOTAL;
  G.bombs.length = 0; G.shots.length = 0; G.splats.length = 0;
  G.shards.length = 0; G.flash = 0;     /* debris does not survive into the next wave */
  G.my.on = false;
  makeUmbrellas();                                 /* fresh cover every wave */
  resetPlayer();
}
/* The held-key flags are left alone. Clearing them used to mean: die with an
     arrow key physically down and the thrower stands still for the whole
     READY beat, because the OS sends no further keydown until its auto-repeat
     arrives. The key is still under your finger; say so. */
function resetPlayer() { G.px = W / 2; }

function resetPositions() {                       /* after losing a life */
  var top = GRID_Y0 + Math.min(4, G.wave - 1) * WAVE_DROP;
  G.gy = top; G.gdir = 1; G.stepT = 0; G.invaded = false;
  for (var i = 0; i < G.inv.length; i++) {
    var o = G.inv[i];
    o.x = G.gx + o.col * CELL_W; o.y = top + o.row * CELL_H;
  }
  G.bombs.length = 0; G.shots.length = 0; G.my.on = false;
  resetPlayer();
}
function newGame() {
  G.score = 0; G.lives = LIFE_START; G.wave = 1; G.timer = 0;
  G.shotsFired = 0; G.shotsKilled = 0; G.lastMysteryAt = -999;
  G.deaths.poop = 0; G.deaths.rush = 0; G.deathWhy = ''; G.killer = null; G.throwT = 0;
  G.deathProg = 0; G.quitMsg = false; G.stink = 0; G.shake = 0; G.flash = 0;
  G.invasion = false;   /* it used to survive newGame, so a fresh run inherited the last run's invasion */
  G.combo = 0; G.comboT = 0;
  G.words.length = 0; G.parts.length = 0; G.shards.length = 0;
  newWave();
}

/* --------------------------------------------- 4. umbrellas: destructible cover
   An umbrella is a cloth grid sampled from the baked sprite. A blast
   punches out the cells inside its radius, and the holes are drawn by
   clipping the sprite cell by cell — so cover erodes the same way it did
   in the 256x320 build, on artwork instead of on blocks. Past
   UMB_INVERT_AT the canopy turns inside out and stops protecting. */
/* Read a sprite's alpha channel, or null if the canvas refuses. A page opened
   straight from file:// that drew PNGs off the disk has a *tainted* canvas -
   <img> from file:// is allowed, reading the canvas back is not - and
   getImageData on one throws. Callers then ask art.js for a procedural redraw:
   the same canopy, drawn by code, always readable. Without this the throw
   landed inside boot() and the game half-started: no ASS hooks, no input
   binding, a page that looked like the game but was not one. */
function alphaOf(s) {
  try { return s.cv.getContext('2d').getImageData(0, 0, s.cv.width, s.cv.height).data; }
  catch (e) { return null; }
}

function makeUmbrellas() {
  G.umb = [];
  var s = A.umbrella('ok');
  for (var i = 0; i < UMB_X.length; i++) {
    var u = { x: UMB_X[i] - s.w / 2, y: GROUND - s.h - 12 - UMB_RISE, w: s.w, h: s.h,
              cw: s.w / UMB_COLS, ch: s.h / UMB_ROWS,
              cells: new Uint8Array(UMB_COLS * UMB_ROWS), gone: 0, inverted: false };
    /* start from the art: a cell exists where the canopy actually is */
    var src = s, d = alphaOf(s);
    if (!d) {
      var pr = A.redraw ? A.redraw('umb:ok:' + A.scale()) : null;
      if (pr) { src = pr; d = alphaOf(pr); }
    }
    if (!d) {
      for (var i0 = 0; i0 < u.cells.length; i0++) u.cells[i0] = 1;
    } else for (var r = 0; r < UMB_ROWS; r++) {
      for (var c = 0; c < UMB_COLS; c++) {
        /* cell centre in world px -> baked px, including the sprite's pad slack */
        var px = Math.round(((c + 0.5) * u.cw + src.pad) * A.SS);
        var py = Math.round(((r + 0.5) * u.ch + src.pad) * A.SS);
        px = clamp(px, 0, src.cv.width - 1); py = clamp(py, 0, src.cv.height - 1);
        u.cells[r * UMB_COLS + c] = d[(py * src.cv.width + px) * 4 + 3] > 40 ? 1 : 0;
      }
    }
    /* Cloth is cover; a stick is not. Below the widest row of the dome the
       sampled alpha is the shaft and the handle, one or two cells wide, and
       treating that as protection shielded a lane with an invisible pole. The
       canopy band is recorded so the harness can say WHERE the cover is. */
    var wideRow = 0, wideN = 0;
    for (var r2 = 0; r2 < UMB_ROWS; r2++) {
      var n2 = 0;
      for (var c2 = 0; c2 < UMB_COLS; c2++) if (u.cells[r2 * UMB_COLS + c2]) n2++;
      if (n2 > wideN) { wideN = n2; wideRow = r2; }
    }
    for (var r3 = wideRow + 1; r3 < UMB_ROWS; r3++) {
      var n3 = 0;
      for (var c3 = 0; c3 < UMB_COLS; c3++) if (u.cells[r3 * UMB_COLS + c3]) n3++;
      if (n3 <= 5) for (var c4 = 0; c4 < UMB_COLS; c4++) u.cells[r3 * UMB_COLS + c4] = 0;
    }
    var topRow = 0;
    while (topRow < UMB_ROWS) {
      var any = false;
      for (var c5 = 0; c5 < UMB_COLS; c5++) if (u.cells[topRow * UMB_COLS + c5]) { any = true; break; }
      if (any) break;
      topRow++;
    }
    u.canopyTop = u.y + topRow * u.ch;
    u.canopyBot = u.y + (wideRow + 1) * u.ch;
    u.total = umbTotal(u);
    G.umb.push(u);
  }
}
function umbTotal(u) {
  var n = 0;
  for (var i = 0; i < u.cells.length; i++) if (u.cells[i]) n++;
  return n;
}
function blastUmbrella(u, cx, cy, radius) {
  var hits = 0, before = umbTotal(u);
  for (var r = 0; r < UMB_ROWS; r++) {
    for (var c = 0; c < UMB_COLS; c++) {
      if (!u.cells[r * UMB_COLS + c]) continue;
      var bx = u.x + c * u.cw + u.cw / 2, by = u.y + r * u.ch + u.ch / 2;
      var dx = bx - cx, dy = by - cy;
      if (dx * dx + dy * dy <= radius * radius) { u.cells[r * UMB_COLS + c] = 0; hits++; }
    }
  }
  var rem = umbTotal(u);
  u.gone = u.total ? (u.total - rem) / u.total : 0;
  if (!u.inverted && u.gone >= UMB_INVERT_AT) {
    u.inverted = true;
    word(u.x + u.w / 2, u.y - 16, 'INVERTED!', '#8ce05a');
  }
  return hits;
}
/* returns {u, cx, cy} if this box hits cloth, else null */
function umbrellaAt(x, y, w, h) {
  for (var i = 0; i < G.umb.length; i++) {
    var u = G.umb[i];
    if (u.inverted) continue;
    if (x + w < u.x || x > u.x + u.w || y + h < u.y || y > u.y + u.h) continue;
    for (var r = 0; r < UMB_ROWS; r++) {
      for (var c = 0; c < UMB_COLS; c++) {
        if (!u.cells[r * UMB_COLS + c]) continue;
        var bx = u.x + c * u.cw, by = u.y + r * u.ch;
        if (x < bx + u.cw && x + w > bx && y < by + u.ch && y + h > by) {
          return { u: u, cx: bx + u.cw / 2, cy: by + u.ch / 2 };
        }
      }
    }
  }
  return null;
}

/* --------------------------------------------- 5. the mystery flyby */
function spawnMystery() {
  var berha = (G.wave % BERHA_EVERY) === 0;
  var dir = rng() < 0.5 ? 1 : -1;
  var s = berha ? buttSprite('boss', 0) : goldToilet();
  G.my.on = true; G.my.kind = berha ? 'berha' : 'toilet'; G.my.dir = dir;
  G.my.x = dir > 0 ? -s.w : W;
  G.my.y = MYSTERY_Y;
  G.my.bonus = berha ? BERHA_BONUS : MYSTERY_BONUS[G.shotsFired % MYSTERY_BONUS.length];
  G.lastMysteryAt = G.time;
  S1.honk();
  word(W / 2, MYSTERY_Y + 70, berha ? 'BIG BERHA!' : 'GOLDEN JOHN!', '#ffd23f');
}
function mysteryBox() {
  var s = G.my.kind === 'berha' ? buttSprite('boss', 0) : goldToilet();
  return { x: G.my.x, y: G.my.y, w: s.w, h: s.h };
}
function updateMystery(dt) {
  if (!G.my.on) return;
  var s = G.my.kind === 'berha' ? buttSprite('boss', 0) : goldToilet();
  G.my.x += G.my.dir * MYSTERY_SPEED * dt;
  if (G.my.x > W + 4 || G.my.x + s.w < -4) G.my.on = false;
}

/* ------------------------------------------------- 5b. coming apart
   BIG BERHA does not just switch off: she comes apart into pieces of herself.
   Her sprite is cut on a jittered grid and every cell becomes a shard of her
   own pixels - no new art, and nothing is drawn here that is not already in the
   file, which is why an edited PNG shows up in the debris too. The fragments
   carry spin, gravity and one bounce off the ground, and the source rectangles
   are read straight from the sprite canvas, so the shards are the artwork rather
   than a recolour of it. Loo rolls ride along: existing props, same physics.

   Spectacle only, deliberately. The blast touches no score, no lives, no ranks
   and no bombs, so the wave stays as difficult as it was; a claim in the suite
   holds that line. */
var SHARD_COLS = 7, SHARD_ROWS = 5;
function disintegrate(box, dir) {
  var s = buttSprite('boss', 0);
  var f = s.cv.width / (s.w + 2 * s.pad);        /* sprite canvas px per world px */
  var cw = s.w / SHARD_COLS, ch = s.h / SHARD_ROWS;
  for (var r = 0; r < SHARD_ROWS; r++) {
    for (var col = 0; col < SHARD_COLS; col++) {
      /* a jittered cut, so the blast never reads as a grid of rectangles - but
         clamped to the sprite at both ends, because a source rectangle that runs
         off the canvas edge samples whatever happens to live past it */
      var w = cw * (0.7 + rng() * 0.3), h = ch * (0.7 + rng() * 0.3);
      var x0 = clamp(col * cw + (rng() - 0.5) * cw * 0.35, 0, s.w - w);
      var y0 = clamp(r * ch + (rng() - 0.5) * ch * 0.35, 0, s.h - h);
      var mx = x0 + w / 2, my = y0 + h / 2;
      /* thrown outward from the middle of her, and back against her direction of
         travel, so the trail reads as sheared off rather than sprinkled */
      G.shards.push({
        cv: s.cv, f: f,
        sx: (x0 + s.pad) * f, sy: (y0 + s.pad) * f, sw: w * f, sh: h * f,
        x: box.x + mx, y: box.y + my, w: w, h: h,
        vx: (mx - s.w / 2) / s.w * 150 + (dir > 0 ? -80 : 80) + (rng() - 0.5) * 200,
        vy: -110 - rng() * 220 + (my - s.h / 2) / s.h * 110,
        rot: 0, vr: (1.2 + rng() * 5) * (rng() < 0.5 ? -1 : 1),
        t: 0, life: 1.05 + rng() * 1.2, bounced: false
      });
    }
  }
  for (var i = 0; i < 6; i++) {
    var tp = A.tp(i % 3);
    var tf = tp.cv.width / (tp.w + 2 * tp.pad);
    G.shards.push({
      cv: tp.cv, f: tf, sx: 0, sy: 0, sw: tp.cv.width, sh: tp.cv.height,
      x: box.x + box.w / 2 + (rng() - 0.5) * box.w, y: box.y + box.h / 2,
      w: tp.w + 2 * tp.pad, h: tp.h + 2 * tp.pad,
      vx: (rng() - 0.5) * 480, vy: -180 - rng() * 240,
      rot: rng() * 6, vr: (3 + rng() * 9) * (rng() < 0.5 ? -1 : 1),
      t: 0, life: 1.5 + rng() * 1.2, bounced: false
    });
  }
  G.flash = 0.22;
  G.shake = Math.max(G.shake, 0.95);
  G.stink = Math.max(G.stink, 3.4);
}

/* ------------------------------------------------------------ 6. storage */
var HIGH_KEY = 'assinvaders.high';
var MUTE_KEY = 'assinvaders.muted';
function loadHigh() {
  try { var v = parseInt(global.localStorage.getItem(HIGH_KEY) || '0', 10); return isFinite(v) ? v : 0; }
  catch (e) { return 0; }
}
function saveHigh() {
  if (G.score > G.high) G.high = G.score;
  try { global.localStorage.setItem(HIGH_KEY, String(G.high)); } catch (e) {}
}
function loadMuted() {
  try { return global.localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { return false; }
}
function saveMuted(m) {
  try { global.localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch (e) {}
}

/* --------------------------------------------- 7. audio, placed in the room
   A fart knows where it came from: pan across the stereo field, and a
   `near` factor that drops the level and rolls off the top with height.
   When the samples are unavailable (no AudioContext at all) the
   synthesised SFX carries the same events. */
function panOf(x) { return clamp((x - W / 2) / (W / 2), -1, 1); }
function nearOf(y) { return clamp(1 - (GROUND - y) / (GROUND - PT) * 0.75, 0.25, 1); }
function fartSfx(kind, x, y) {
  if (!S2.ready()) { S1.fart({ base: kind === 'big' ? 48 : 90, dur: kind === 'big' ? 0.7 : 0.28 }); return; }
  S2[kind]({ pan: panOf(x), near: nearOf(y) });
}
function boomSfx(x, y) {
  /* one event, two engines: the sample bank layers six staggered recordings,
     and the synth path builds the same shape from oscillators so a page without
     the bank gets a detonation rather than a burp */
  if (!S2.ready()) { S1.kaboom({ pan: panOf(x), near: nearOf(y) }); return; }
  S2.kaboom({ pan: panOf(x), near: nearOf(y) });
}
function killSfx(x, y) {
  if (!S2.ready()) { S1.squelch(); return; }
  S2.squelch({ pan: panOf(x), near: nearOf(y) });
}
/* where the living arses actually stand, in stereo terms */
function fartSpots() {
  var spots = [];
  for (var i = 0; i < G.inv.length; i++) {
    if (!G.inv[i].alive) continue;
    var e = extentOf(G.inv[i]);
    spots.push({ pan: panOf(e.cx), near: nearOf(e.bottom) });
  }
  return spots;
}
function groupFart() {
  if (!S2.ready()) { S1.groupFart(); return; }
  S2.group(fartSpots());
}

/* --------------------------------------------------------- 8. the shooter */
function addScore(n) {
  G.score += n;
  if (G.score > G.high) G.high = G.score;
}
function word(x, y, txt, col) { G.words.push({ x: x, y: y, t: 0, txt: txt, col: col || '#ffd23f' }); }
function splat(x, y) { G.splats.push({ x: x, y: y, t: 0 }); }
function burst(x, y, cols, count) {
  var n = count || 10;
  for (var i = 0; i < n; i++) {
    var ang = (i / n) * Math.PI * 2 + (rng() - 0.5) * 0.5;
    var spd = 90 + rng() * 190;
    G.parts.push({
      x: x, y: y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd - 60,
      r: 3 + rng() * 4.5,
      col: cols[(rng() * cols.length) | 0],
      t: 0, life: 0.42 + rng() * 0.25
    });
  }
}

function fire() {
  if (G.state !== 'playing') return;
  if (G.shots.length >= MAX_SHOTS) return;
  var s = A.plungerShot();
  /* it leaves from the top of his reach, not from the porcelain, and the arm
     starts its swing on the same frame, so the throw has a visible cause */
  G.shots.push({ x: G.px - s.w / 2, y: PLAYER_Y - FIG_H - 12, vy: -SHOT_SPEED, t: 0 });
  G.throwT = THROW_T;
  G.shotsFired++;
  if (G.shotsFired % MYSTERY_EVERY === 0 && !G.my.on) spawnMystery();
  S1.plungerUp();
}

/* --------------------------------------------- 9. the marching formation */
function marchExtent() {
  var minx = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (var i = 0; i < G.inv.length; i++) {
    var o = G.inv[i];
    if (!o.alive) continue;
    var e = extentOf(o);
    if (e.x < minx) minx = e.x;
    if (e.x + e.w > maxx) maxx = e.x + e.w;
    if (e.bottom > maxy) maxy = e.bottom;
  }
  return { minx: minx, maxx: maxx, maxy: maxy };
}

function marchStep() {
  var e = marchExtent();
  if (e.minx === Infinity) return 0;
  var hitLeft = e.minx - STEP_X < SIDE, hitRight = e.maxx + STEP_X > W - SIDE;
  if ((G.gdir > 0 && hitRight) || (G.gdir < 0 && hitLeft)) {
    G.gdir = -G.gdir;                                  /* turn and drop a row */
    /* the line is a wall, not a threshold: they reach it and stop, so the
       closest they ever get to the toilet is exactly INVADE_Y's clearance */
    if (e.maxy + DROP_Y > INVADE_Y) G.invaded = true;
    else {
      for (var i = 0; i < G.inv.length; i++) G.inv[i].y += DROP_Y;
      G.gy += DROP_Y;
    }
  } else {
    for (var j = 0; j < G.inv.length; j++) G.inv[j].x += G.gdir * STEP_X;
    G.gx += G.gdir * STEP_X;
  }
  G.frame ^= 1;                                        /* every arse clenches, then spreads */
  G.beat = (G.beat + 1) & 3;
  /* the heartbeat of the march comes from the formation itself: a real lip
     flutter, placed where the ranks actually stand, tightening with them */
  if (!S2.march(G.beat, 1 - G.alive / TOTAL, panOf((e.minx + e.maxx) / 2))) {
    /* march() says no for two different reasons. No samples: the synth tuba is
       the intended fallback. Bus at its voice ceiling: that is the exact case
       the sfx2 budget comment swears must stay silent, and it used to add an
       unbudgeted tuba note per step precisely when eleven farts were live. */
    if (!S2.voices || !S2.maxVoices || S2.voices() < S2.maxVoices()) S1.blurp(G.beat);
  }
  return 1;
}

function lowestArses() {                               /* only the front rank lets go */
  var best = {}, out = [];
  for (var i = 0; i < G.inv.length; i++) {
    var o = G.inv[i];
    if (!o.alive) continue;
    if (!best[o.col] || o.y > best[o.col].y) best[o.col] = o;
  }
  for (var k in best) out.push(best[k]);
  return out;
}

function maybeBomb(dt) {
  if (G.noBombs) return;                     /* test hook: isolate one mechanic */
  if (G.bombs.length >= MAX_BOMBS || G.alive <= 0) return;
  if (rng() > clamp(dt / bombRate(), 0, 1)) return;
  var shooters = lowestArses();
  if (!shooters.length) return;
  var o = shooters[(rng() * shooters.length) | 0];
  var e = extentOf(o);
  var kinds = ['turd', 'swirl', 'soft'];
  /* the one that drops it SQUEEZES - see STRAIN below */
  o.strain = STRAIN;
  G.bombs.push({ x: e.cx, y: e.bottom, vy: bombSpeed(),
                 k: kinds[(rng() * kinds.length) | 0], t: 0 });
  fartSfx(rng() < 0.6 ? 'small' : (rng() < 0.5 ? 'pop' : 'mid'), e.cx, e.bottom);
}

/* ------------------------------------------------------- 10. projectiles */
function playerBox() {
  return { x: G.px - PLAYER_BOX_W / 2, y: PLAYER_Y - FIG_H,
           w: PLAYER_BOX_W, h: PLAYER_BOX_H + FIG_H };
}
  /* The thing that ended the life, still drawn while you die, in the game's
     ink language: the poop stamped into the bowl with a starburst of cut
     lines, or the rank that crossed the line ringed with a drop line to your
     head. Nothing about a death should be a matter of trusting the tally. */
  function drawKiller(c) {
    var k = G.killer;
    if (!k || (G.state !== 'dying' && G.state !== 'gameover')) return;
    var a = Math.max(0, Math.min(1, G.timer / 0.35));
    if (G.state === 'gameover') a = 0.55;
    c.save();
    c.globalAlpha = a;
    c.strokeStyle = '#ff6a52'; c.lineCap = 'round';
    if (k.rush) {
      c.lineWidth = 3.5;
      c.beginPath(); c.arc(k.x, k.y - 40, 62, 0, Math.PI * 2); c.stroke();
      c.setLineDash([9, 7]); c.lineDashOffset = -G.time * 22;
      c.beginPath(); c.moveTo(k.x, k.y + 26); c.lineTo(k.x, PLAYER_Y - 6); c.stroke();
      c.setLineDash([]);
      c.beginPath(); c.moveTo(k.x - 9, PLAYER_Y - 20); c.lineTo(k.x, PLAYER_Y - 4);
      c.lineTo(k.x + 9, PLAYER_Y - 20); c.stroke();
    } else {
      var ps = A.poop(k.k, 0);
      c.drawImage(ps.cv, k.x - ps.w / 2, k.y - ps.h + 2, ps.w, ps.h);
      /* a burst of cut ink lines, the way the cutouts mark an impact */
      c.lineWidth = 3;
      for (var i = 0; i < 9; i++) {
        var an = (i / 9) * Math.PI * 2 + 0.3;
        var r0 = 15, r1 = 15 + 9 + 4 * (i % 3);
        c.beginPath();
        c.moveTo(k.x + Math.cos(an) * r0, k.y - 8 + Math.sin(an) * r0);
        c.lineTo(k.x + Math.cos(an) * r1, k.y - 8 + Math.sin(an) * r1);
        c.stroke();
      }
      /* and a mark burned into the bowl itself */
      c.lineWidth = 2.5;
      c.beginPath(); c.arc(k.x, k.y + 10, 12, 0.15 * Math.PI, 0.85 * Math.PI); c.stroke();
    }
    c.restore();
    c.lineCap = 'butt';
  }

function killPlayer(reason) {
  if (G.state !== 'playing') return;
  /* one death, one life, and never below zero: the HUD draws exactly G.lives
     toilets, so a negative figure would be a row that lies. The clamp is what
     makes `lives === 0` mean "that was the last one" everywhere else. */
  G.lives = Math.max(0, G.lives - 1);
  var rush = (reason === 'invasion');
  G.deaths[rush ? 'rush' : 'poop']++;
  G.deathWhy = rush ? 'rush' : 'poop';
  G.state = 'dying'; G.timer = T_DYING; G.deathProg = 0; G.invasion = rush;
  G.stink = 1.8; G.shake = 0.6;
  fartSfx('big', G.px, PLAYER_Y);
  /* the reason is printed: dying to the ranks with no poop anywhere around
     felt like a bug, because it was a rule the screen never showed */
  word(G.px, PLAYER_Y - 40, rush ? 'THEY REACHED YOU' : 'GET SOME SOAP',
       rush ? '#ff6a52' : '#ff7fb2');
  splat(G.px, GROUND - 8);
}
function gameOver() {
  G.state = 'gameover'; G.timer = 0; saveHigh();
  /* the sad trombone has been in the sample set since the first day of this
     fork and nothing ever played it: the run used to end in silence */
  S1.trombone();
}
function waveCleared() {
  G.state = 'waveclear'; G.timer = T_WAVE;
  /* the ranks flee up the scale, with the synth flush underneath as the water:
     the sample palette has no toilet in it, and the screen says FLUSH. Two
     layers meeting on one bus is exactly what the compressor is there for. */
  S2.fanfare(fartSpots());
  S1.flush();
  word(W / 2, H / 2, 'WAVE CLEARED — FLUSH!', '#ffd23f');
  /* the reward, said out loud and in a different colour so it does not read as
     part of the wave banner */
  if (G.lives < MAX_LIVES) {
    G.lives++;
    word(W / 2, H / 2 + 42, 'EXTRA FLUSH!', '#8ce05a');
    S1.honk();   /* the 1-up horn lives in the sample set, not the synth */
  } else {
    addScore(150);
    word(W / 2, H / 2 + 42, 'FULL UP — +150', '#8ce05a');
  }
}

function shotBox(s) { var t = A.plungerShot(); return { x: s.x, y: s.y, w: t.w, h: t.h }; }
function bombBox(b) { var p = A.poop(b.k, 0); return { x: b.x - p.w / 2, y: b.y, w: p.w, h: p.h }; }

function updateShots(dt) {
  for (var i = G.shots.length - 1; i >= 0; i--) {
    var s = G.shots[i];
    s.y += s.vy * dt; s.t += dt;
    var sb = shotBox(s);
    if (sb.y + sb.h < PT) { G.shots.splice(i, 1); continue; }   /* flew off the top */

    /* a stream can also cut an incoming poop in half (classic behaviour) */
    var bombHit = -1;
    for (var j = 0; j < G.bombs.length; j++) {
      if (overlap(sb, bombBox(G.bombs[j]))) { bombHit = j; break; }
    }
    if (bombHit >= 0) {
      var b = G.bombs[bombHit];
      splat(b.x, b.y); G.bombs.splice(bombHit, 1); G.shots.splice(i, 1);
      S1.splat();
      continue;
    }
    if (G.my.on && overlap(sb, mysteryBox())) {
      var mb = mysteryBox(), mcx = mb.x + mb.w / 2, mcy = mb.y + mb.h / 2;
      addScore(G.my.bonus);
      word(mcx, mb.y, '+' + G.my.bonus, '#ffd23f');
      if (G.my.kind === 'berha') {
        /* 500 points and a debut of her own: she earns the full disintegration,
           not the splat a rank gets. The golden toilet keeps the small version:
           it is a bonus, not an event. */
        disintegrate(mb, G.my.dir);
        boomSfx(mcx, mb.y);
        word(mcx, mb.y + mb.h + 12, 'BERHA DOWN!', '#ff8fbd');
      } else {
        splat(mcx, mcy);
        G.shake = Math.max(G.shake, 0.3);
        fartSfx('big', G.my.x, G.my.y);
      }
      G.my.on = false; G.shots.splice(i, 1);
      continue;
    }
    var cov = umbrellaAt(sb.x, sb.y, sb.w, sb.h);
    if (cov) {
      blastUmbrella(cov.u, cov.cx, cov.cy, 13);          /* your own fire eats your cover */
      splat(cov.cx, cov.cy); G.shots.splice(i, 1);
      S1.splat();
      continue;
    }
    var prey = null;
    for (var k = 0; k < G.inv.length; k++) {
      var o = G.inv[k];
      if (!o.alive) continue;
      if (overlap(sb, extentOf(o))) { prey = o; break; }
    }
    if (prey) {
      var pe = extentOf(prey);
      prey.hp = (prey.hp || 1) - 1;
      prey.hitFlash = 0.14;
      G.shots.splice(i, 1);
      if (prey.hp > 0) {
        G.shake = Math.max(G.shake, 0.12);
        S1.thwock();
        burst(pe.cx, pe.y + pe.h / 2, ['#5c86b8', '#e8c46a', '#ffffff'], 7);
        word(pe.cx, pe.y, 'DENIM ARMOR!', '#9fc0e4');
      } else {
        prey.alive = false; G.alive--; G.shotsKilled++;
        G.combo = G.comboT > 0 ? Math.min(8, G.combo + 1) : 1;
        G.comboT = 2.4;
        var pts = ROW_SCORE[prey.row] + (G.combo > 1 ? (G.combo - 1) * 5 : 0);
        addScore(pts);
        G.shake = Math.max(G.shake, 0.16);
        splat(pe.cx, pe.y + pe.h / 2);
        burst(pe.cx, pe.y + pe.h / 2, ['#ffd23f', '#8ce05a', '#ff8fbd', '#ffffff'], 12);
        killSfx(pe.cx, pe.bottom);
        var tag = ['THWOCK!', 'BRAP!', 'MOONED!', 'SPLAT!', 'AIRBRUSH!', 'WIPE OUT!'][(rng() * 6) | 0];
        if (G.combo >= 3) tag += ' x' + G.combo;
        word(pe.cx, pe.y, tag);
        if (G.alive <= 0) waveCleared();
      }
    }
  }
}

function updateBombs(dt) {
  for (var i = G.bombs.length - 1; i >= 0; i--) {
    var b = G.bombs[i];
    b.y += b.vy * dt; b.t += dt;
    var bb = bombBox(b);
    if (bb.y > GROUND) {
      G.bombs.splice(i, 1); splat(b.x, GROUND + 6); S1.splat(); continue;
    }
    if (bb.y + bb.h < PT) continue;
    /* COVER FIRST: a poop that lands on cloth never gets the chance to land on
       the man, whatever order their boxes happen to overlap in. Asking the
       player first is what made the umbrellas look useless once his head rose
       above the canopy. */
    var cov = umbrellaAt(bb.x, bb.y, bb.w, bb.h);
    if (cov) {
      blastUmbrella(cov.u, cov.cx, cov.cy, 11);
      splat(cov.cx, cov.cy); G.bombs.splice(i, 1);
      word(cov.u.x + cov.u.w / 2, cov.u.y - 12, 'SPLAT', '#8ce05a');
      S1.splat();
      continue;
    }
    if (G.state === 'playing' && overlap(bb, playerBox())) {
      /* THE THING THAT KILLED YOU STAYS ON SCREEN. The old code deleted the
         bomb in the same frame it landed, so for the whole 1.4 s death
         animation there was no poop anywhere near the toilet - which is
         precisely why "I don't think I was hit by a poop" kept being true
         from the chair. The killer is stamped on the bowl and marked. */
      G.killer = { x: b.x, y: bb.y + bb.h - 3, k: b.k, t: 0, rush: false };
      G.bombs.splice(i, 1); killPlayer('bomb'); continue;
    }
  }
}

/* arses that reach the toilet have broken through: run over */
function lowestArse() {
  var best = null;
  for (var i = 0; i < G.inv.length; i++) {
    var o = G.inv[i];
    if (!o.alive) continue;
    var ex = extentOf(o);
    if (!best || ex.bottom > best.bottom) best = { cx: ex.cx, bottom: ex.bottom };
  }
  return best;
}

function checkInvasion() {
  /* two ways the ranks win: marchStep refused to drop them past the line
     (G.invaded), or a rank is sitting on it. Either way the one that got
     there is ringed and has a line drawn down to your head - same rule as
     the poop: a death you cannot see is a death you will blame on the game. */
  var at = G.invaded;
  if (!at) {
    var e = marchExtent();
    at = e.maxy !== -Infinity && e.maxy >= INVADE_Y;
  }
  if (!at) return;
  var low = lowestArse();
  G.killer = low ? { x: low.cx, y: low.bottom, t: 0, rush: true } : null;
  killPlayer('invasion');
}

/* ------------------------------------------------------------ 11. simulate */
function simulate(dt) {
  dt = dt || DT;
  G.time += dt; G.tick++;
  /* A pause has to be a still frame. Measured before: 400 paused frames ran
     the 2.4 s combo window from 2.00 down to 0.00 and expired every popup, so
     pausing cost you the chain you were building. */
  var frozen = G.state === 'paused';
  if (G.stink > 0) G.stink = Math.max(0, G.stink - dt);
  if (!frozen && G.throwT > 0) G.throwT = Math.max(0, G.throwT - dt);
  if (!frozen) updateStrain(dt);
  if (G.shake > 0) G.shake = Math.max(0, G.shake - dt);   /* clamped: subtracting a frame of dt left it at about -0.017 forever, which the audit caught */
  if (!frozen && G.comboT > 0) { G.comboT = Math.max(0, G.comboT - dt); if (G.comboT === 0) G.combo = 0; }
  if (!frozen) for (var hf = 0; hf < G.inv.length; hf++) if (G.inv[hf].hitFlash > 0) G.inv[hf].hitFlash = Math.max(0, G.inv[hf].hitFlash - dt);

  switch (G.state) {
    case 'playing':
      updatePlayer(dt);
      G.stepT += dt;
      if (G.noMarch) G.stepT = 0;              /* test hook: hold the ranks still */
      else {
        var iv = stepInterval();
        while (G.stepT >= iv) { G.stepT -= iv; if (G.alive > 0) marchStep(); }
      }
      maybeBomb(dt);
      updateShots(dt);
      updateBombs(dt);
      updateMystery(dt);
      /* a wave you just finished beats an invasion happening on the same
         frame: the last arse died, you earned the wave */
      if (G.alive <= 0 && G.state === 'playing') waveCleared();
      else checkInvasion();
      break;
    case 'ready':
      updatePlayer(dt);                              /* you may line up early */
      G.timer = Math.max(0, G.timer - dt);   /* clamped: the transition test is <= 0, but it left a hair of negative time lying around */
      if (G.timer <= 0) G.state = 'playing';
      break;
    case 'dying':
      G.timer = Math.max(0, G.timer - dt);   /* clamped: the transition test is <= 0, but it left a hair of negative time lying around */
      G.deathProg = clamp(1 - G.timer / T_DYING, 0, 1);
      if (G.timer <= 0) {
        /* the ONLY way a run ends is spending the last life. A rush used to
           jump the queue here (`|| G.invasion`), ending the run at any life
           count while the HUD still showed toilets in it. */
        if (G.lives <= 0) gameOver();
        else { resetPositions(); G.state = 'ready'; G.timer = T_READY; }
      }
      break;
    case 'waveclear':
      G.timer = Math.max(0, G.timer - dt);   /* clamped: the transition test is <= 0, but it left a hair of negative time lying around */
      if (G.timer <= 0) {
        G.wave++; newWave(); G.state = 'ready'; G.timer = T_READY;
      }
      break;
    case 'paused':
      break;                                        /* nothing moves: see frozen above */
    default: break;                                  /* title / gameover / quit */
  }
  if (!frozen) {
    for (var i = G.splats.length - 1; i >= 0; i--) { G.splats[i].t += dt; if (G.splats[i].t > 9) G.splats.splice(i, 1); }
    for (var j = G.words.length - 1; j >= 0; j--) { G.words[j].t += dt; if (G.words[j].t > 1.1) G.words.splice(j, 1); }
    for (var p = G.parts.length - 1; p >= 0; p--) {
      var pt = G.parts[p];
      pt.t += dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 420 * dt;
      if (pt.t >= pt.life) G.parts.splice(p, 1);
    }
    /* shards: heavier than the confetti particles, so a steeper gravity, and
       one bounce - debris that keeps bouncing reads as a trampoline, debris
       that never lands reads as smoke */
    for (var q = G.shards.length - 1; q >= 0; q--) {
      var sd = G.shards[q];
      sd.t += dt; sd.x += sd.vx * dt; sd.y += sd.vy * dt; sd.vy += 640 * dt; sd.rot += sd.vr * dt;
      if (!sd.bounced && sd.y + sd.h / 2 > GROUND) {
        sd.y = GROUND - sd.h / 2; sd.vy *= -0.32; sd.vx *= 0.55; sd.vr *= 0.4; sd.bounced = true;
      }
      if (sd.t >= sd.life) G.shards.splice(q, 1);
    }
    if (G.flash > 0) G.flash = Math.max(0, G.flash - dt);
  }
}

/* ------------------------------------------------- the man on the toilet
   Cut from the same paper as everything else: flat fills, ink outlines, and an
   arm that swings from a windup to straight over his head when a plunger goes
   away. He is drawn BEFORE the bowl, which is what makes him sitting in it. */
function drawThrower(c) {
  var x = G.px, seatTop = PLAYER_Y;
  var p = G.throwT > 0 ? 1 - G.throwT / THROW_T : 1;
  var swing = G.throwT > 0 ? Math.sin(Math.PI * Math.min(1, p * 1.25)) : 0;
  var arm = 2.35 + (-0.12 - 2.35) * swing;
  var ink = '#22150c';
  var bob = 2 * swing;
  c.save();
  c.lineJoin = 'round'; c.lineCap = 'round';
  var shy = seatTop - FIG_H + 20 - bob;                  /* the shoulder line */
  var waistY = shy + 24, hipY = seatTop + 19;            /* the hem lands ON the rim, not above it */
  var hipW = 33, waistW = 17, shW = 21;

  /* Boxer shorts, drawn before the shirt. This is the band that used to be a
     bare cylinder, and it has to do the sitting: the silhouette flares from
     the waist out past the bowl, and each thigh runs DOWN the outside of the
     pedestal. That matters more than it sounds - the bowl is rendered after
     the man, so anything inside the seat ring (a 75 px ellipse) is erased.
     Hips and thighs that stay within that ellipse cannot be seen at all, no
     matter how carefully they are drawn. Outside it, they can. */
  var thighW = 52;                     /* wider than the bowl: that is the whole trick */
  c.beginPath();
  c.moveTo(x - hipW, hipY - 14);
  c.quadraticCurveTo(x - hipW - 12, hipY - 4, x - thighW, hipY + 13);    /* outer thigh, down the side of the bowl */
  c.lineTo(x - thighW + 9, hipY + 22);                                   /* the knee, behind the pedestal */
  c.quadraticCurveTo(x - 30, hipY + 20, x - 24, hipY + 9);               /* inner thigh, into the water */
  c.lineTo(x + 24, hipY + 9);
  c.quadraticCurveTo(x + 30, hipY + 20, x + thighW - 9, hipY + 22);
  c.lineTo(x + thighW, hipY + 13);
  c.quadraticCurveTo(x + hipW + 12, hipY - 4, x + hipW, hipY - 14);
  c.closePath();
  /* Olive, deliberately: his shorts used to be #5d7186, which is within a hair
     of the bowl's own shadow (#5f7688), so the hips dissolved into the toilet. */
  c.fillStyle = '#6e7a45'; c.fill();
  c.strokeStyle = ink; c.lineWidth = 2.4; c.stroke();
  c.strokeStyle = 'rgba(232,238,214,0.32)'; c.lineWidth = 1.6;           /* crease down each thigh */
  c.beginPath(); c.moveTo(x - hipW - 8, hipY - 6); c.lineTo(x - thighW + 3, hipY + 14); c.stroke();
  c.beginPath(); c.moveTo(x + hipW + 8, hipY - 6); c.lineTo(x + thighW - 3, hipY + 14); c.stroke();
  c.fillStyle = 'rgba(30,34,18,0.22)';                                  /* the underside of each thigh */
  c.beginPath(); c.moveTo(x - thighW + 2, hipY + 12); c.lineTo(x - thighW + 11, hipY + 21);
  c.lineTo(x - thighW + 16, hipY + 15); c.closePath(); c.fill();
  c.beginPath(); c.moveTo(x + thighW - 2, hipY + 12); c.lineTo(x + thighW - 11, hipY + 21);
  c.lineTo(x + thighW - 16, hipY + 15); c.closePath(); c.fill();

  /* Torso: a back that cinches at the natural waist and flares out to the hips.
     Straight sides were the whole reason he read as a cylinder, and a waist
     that gets NARROWER going down is the opposite of a seated man. */
  c.beginPath();
  c.moveTo(x - shW, shy);
  c.quadraticCurveTo(x - waistW - 3, waistY - 10, x - waistW, waistY);
  c.quadraticCurveTo(x - hipW + 1, waistY + 8, x - hipW, hipY);
  c.lineTo(x + hipW, hipY);
  c.quadraticCurveTo(x + hipW - 1, waistY + 8, x + waistW, waistY);
  c.quadraticCurveTo(x + waistW + 3, waistY - 10, x + shW, shy);
  c.closePath();
  c.fillStyle = '#d8b25a'; c.fill();
  c.strokeStyle = ink; c.lineWidth = 2.6; c.stroke();
  c.save(); c.clip();                                   /* one soft flank shadow: volume, not fill */
  c.fillStyle = 'rgba(90,60,25,0.15)';
  c.beginPath(); c.ellipse(x - shW + 1, waistY, 9, 24, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = 'rgba(255,240,210,0.13)';
  c.beginPath(); c.ellipse(x + shW - 6, shy + 12, 7, 16, 0, 0, Math.PI * 2); c.fill();
  c.restore();
  c.strokeStyle = 'rgba(34,21,12,0.45)'; c.lineWidth = 1.8;   /* the shirt hem, bowed */
  c.beginPath(); c.moveTo(x - hipW + 1, hipY - 13);
  c.quadraticCurveTo(x, hipY - 9, x + hipW - 1, hipY - 13); c.stroke();
  c.fillStyle = '#c19b45';
  c.fillRect(x - 9, shy - 6, 18, 8);
  c.strokeStyle = ink; c.lineWidth = 2; c.strokeRect(x - 9, shy - 6, 18, 8);

  /* Far arm, braced: it goes down and out to his own hip, so the hand lands on
     a part of him that exists. It used to rest on a knee that was never drawn. */
  c.strokeStyle = ink; c.lineWidth = 11;
  c.beginPath(); c.moveTo(x - 19, shy + 3); c.lineTo(x - 31, hipY - 9); c.stroke();
  c.strokeStyle = '#d8b25a'; c.lineWidth = 7;
  c.beginPath(); c.moveTo(x - 19, shy + 3); c.lineTo(x - 31, hipY - 9); c.stroke();
  c.fillStyle = '#d87c42';
  c.beginPath(); c.ellipse(x - 34, hipY - 5, 5.2, 4.4, 0.35, 0, Math.PI * 2); c.fill();
  c.strokeStyle = ink; c.lineWidth = 2; c.stroke();

  /* the head, seen from behind: hair, two ears, no face to draw */
  var hy = shy - 14;
  c.fillStyle = '#5a3a22';
  c.beginPath(); c.arc(x, hy, 13, 0, Math.PI * 2); c.fill();
  c.strokeStyle = ink; c.lineWidth = 2.6; c.stroke();
  c.fillStyle = '#d87c42';
  c.beginPath(); c.ellipse(x - 13, hy + 1, 3.4, 4.6, 0, 0, Math.PI * 2); c.fill();
  c.lineWidth = 1.8; c.stroke();
  c.beginPath(); c.ellipse(x + 13, hy + 1, 3.4, 4.6, 0, 0, Math.PI * 2); c.fill();
  c.stroke();
  c.fillStyle = '#d87c42';
  c.fillRect(x - 6, hy + 9, 12, 5);

  /* the throwing arm: ink first, then the colour inside it */
  var hx = x + 17 + Math.sin(arm) * 30, hh = shy - Math.cos(arm) * 30;
  c.strokeStyle = ink; c.lineWidth = 12;
  c.beginPath(); c.moveTo(x + 17, shy + 2); c.lineTo(hx, hh); c.stroke();
  c.strokeStyle = '#d87c42'; c.lineWidth = 7.5;
  c.beginPath(); c.moveTo(x + 17, shy + 2); c.lineTo(hx, hh); c.stroke();
  c.fillStyle = '#d87c42';
  c.beginPath(); c.arc(hx, hh, 5.5, 0, Math.PI * 2); c.fill();
  c.strokeStyle = ink; c.lineWidth = 2.2; c.stroke();
  /* the spare he is loading, fading out as the arm comes over */
  if (swing < 0.55) {
    c.save(); c.globalAlpha = 1 - swing / 0.55;
    A.blit(c, A.plungerShot(), hx - 8, hh - 6);
    c.restore();
  }
  c.restore();
}

function updateStrain(dt) {
  for (var i = 0; i < G.inv.length; i++) if (G.inv[i].strain > 0) G.inv[i].strain -= dt;
}

function updatePlayer(dt) {
  var d = (G.keyR ? 1 : 0) - (G.keyL ? 1 : 0);
  if (d) G.px = clamp(G.px + d * PLAYER_SPEED * dt, SIDE + PLAYER_BOX_W / 2, W - SIDE - PLAYER_BOX_W / 2);
}

/* autopilot: only used by #demo (screenshots) and the stress harness.
   It steps out of a falling poop instead of standing in it and hoping, and
   it never fires into its own cover — a lane blocked by cloth is ignored. */
function laneClearAt(x) {
  for (var i = 0; i < G.umb.length; i++) {
    var u = G.umb[i];
    if (u.inverted || x < u.x || x > u.x + u.w) continue;
    var c = Math.floor((x - u.x) / u.cw);
    if (c < 0 || c >= UMB_COLS) continue;
    for (var r = 0; r < UMB_ROWS; r++) if (u.cells[r * UMB_COLS + c]) return false;
  }
  return true;
}
function autopilot() {
  G.keyL = G.keyR = false;

  /* first, survive: a poop dropping onto our own lane gets stepped out of */
  var threat = null;
  for (var b = 0; b < G.bombs.length; b++) {
    var bo = G.bombs[b];
    if (Math.abs(bo.x - G.px) < PLAYER_BOX_W / 2 + 6 && bo.y < PLAYER_Y && PLAYER_Y - bo.y < 200) {
      if (!threat || bo.y > threat.y) threat = bo;
    }
  }
  if (threat) {
    if (threat.x < G.px) G.keyR = true; else G.keyL = true;
    fire();
    return true;
  }

  var marchV = G.gdir * STEP_X / stepInterval();
  var target = null, aim = 0, best = Infinity;
  for (var i = 0; i < G.inv.length; i++) {
    var o = G.inv[i];
    if (!o.alive) continue;
    var e = extentOf(o);
    var flight = Math.max(0, (PLAYER_Y - e.bottom) / SHOT_SPEED);
    var cx = e.cx + marchV * flight;                  /* lead the march */
    if (cx < SIDE || cx > W - SIDE) continue;
    if (!laneClearAt(cx)) continue;                   /* never fire into cover */
    var d = Math.abs(cx - G.px);
    if (d < best) { best = d; target = o; aim = cx; }
  }
  if (G.my.on) {                                      /* a flyby is worth more than a rank */
    var mb = mysteryBox(), mx = mb.x + mb.w / 2 + G.my.dir * MYSTERY_SPEED * ((PLAYER_Y - mb.y) / SHOT_SPEED);
    if (mx > SIDE && mx < W - SIDE) { aim = mx; best = 0; }
  }
  if (best !== Infinity) {
    if (aim < G.px - 6) G.keyL = true;
    else if (aim > G.px + 6) G.keyR = true;
    fire();
  }
  return !!target;
}

/* ------------------------------------------------------------- 12. render */
var DPR = 1, canvas = null, ctx = null, backdrop = null;

/* The sky is one painting, not a per-window computation. The file is the
   design-size master - 1280x720 - and the canvas it lands on is whatever this
   window turned out to be, so it is fitted rather than cropped: one thing to
   paint, and a 2x screen gets an upscale instead of a second file to keep in
   step. Asked for at module load so the boot gate has it decoded before the
   first frame, same as every other asset; if the file is missing the drawing
   below makes the sky instead, and the game is unchanged. */
var BACKDROP_KEY = 'sprites/backdrop.png';
if (global.ASSETS) global.ASSETS.image(BACKDROP_KEY);

function bakeBackdrop(scale) {
  if (scale === undefined) scale = DPR;
  var c = document.createElement('canvas');
  c.width = W * scale; c.height = H * scale;
  var g = c.getContext('2d');
  var im = global.ASSETS ? global.ASSETS.peek(BACKDROP_KEY) : null;
  if (im) {
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(im, 0, 0, c.width, c.height);
    return c;
  }
  g.setTransform(scale, 0, 0, scale, 0, 0);
  var sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#080f1c'); sky.addColorStop(0.6, '#13253a'); sky.addColorStop(1, '#1b3350');
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  /* a distant city of porta-potties */
  g.fillStyle = '#101d2c';
  for (var i = 0; i < 26; i++) {
    var bw = 34 + (i * 37) % 40, bh = 40 + (i * 53) % 90, bx = i * 52 - 20;
    g.fillRect(bx, GROUND - bh, bw, bh);
    g.fillRect(bx + bw * 0.3, GROUND - bh - 16, bw * 0.4, 16);
  }
  g.fillStyle = '#22405c'; g.fillRect(0, GROUND, W, H - GROUND);
  g.fillStyle = '#2c4f6e';
  for (var k = 0; k < W; k += 48) g.fillRect(k, GROUND, 24, 5);
  return c;
}

/* the mystery flyby: the plunger-toilet rendered in gold */
var gold = null;
function goldToilet() {
  if (gold) return gold;
  var s = A.toilet(0);
  var c = document.createElement('canvas');
  c.width = s.cv.width; c.height = s.cv.height;
  var g = c.getContext('2d');
  g.drawImage(s.cv, 0, 0);
  g.globalCompositeOperation = 'source-atop';
  var grad = g.createLinearGradient(0, 0, 0, s.cv.height);
  grad.addColorStop(0, '#ffe98a'); grad.addColorStop(0.5, '#ffc53f'); grad.addColorStop(1, '#a8741a');
  g.fillStyle = grad; g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'source-over';
  gold = { cv: c, w: s.w, h: s.h, pad: s.pad };
  return gold;
}

function drawUmbrella(g, u) {
  /* the stand: the prop is raised so the canopy clears the thrower's head, and
     this keeps it planted on the floor instead of hovering */
  var mx = Math.round(u.x + u.w / 2), top = u.y + u.h - 2, bot = GROUND;
  g.fillStyle = '#22150c'; g.fillRect(mx - 3, top, 6, bot - top);
  g.fillStyle = '#c9955c'; g.fillRect(mx - 2, top, 4, bot - top - 1);
  g.fillStyle = '#22150c'; g.fillRect(mx - 9, bot - 3, 18, 3);
  if (u.inverted) { A.blit(g, A.umbrella('insideout'), u.x, u.y); return; }
  var s = A.umbrella('ok'), SS = A.SS;
  for (var r = 0; r < UMB_ROWS; r++) {
    for (var c = 0; c < UMB_COLS; c++) {
      if (!u.cells[r * UMB_COLS + c]) continue;
      var wx = u.x + c * u.cw, wy = u.y + r * u.ch;
      /* world -> baked pixels: the baked sprite carries `pad` world px of slack
         around the artwork, and the bitmap itself is SS times the world size */
      g.drawImage(s.cv,
        (wx - u.x + s.pad) * SS, (wy - u.y + s.pad) * SS,
        u.cw * SS + 0.6, u.ch * SS + 0.6,
        wx, wy, u.cw + 0.6, u.ch + 0.6);
    }
  }
}

function drawHud(g) {
  g.fillStyle = 'rgba(6,10,18,0.9)'; g.fillRect(0, 0, W, HUD_H);
  g.font = '700 15px ui-monospace, monospace'; g.textAlign = 'left'; g.fillStyle = '#9a93ab';
  g.fillText('SCORE', 28, 22); g.fillText('WAVE', 200, 22); g.fillText('LIVES', 320, 22);
  g.font = '800 30px ui-monospace, monospace'; g.fillStyle = '#f3eee7';
  g.fillText(String(G.score).padStart(6, '0'), 28, 40);
  g.fillText(String(G.wave), 200, 40);
  for (var i = 0; i < Math.max(0, G.lives); i++) A.blit(g, A.tp(i % 3), 320 + i * 26, 26, 0.42, 0.42);
  g.textAlign = 'right'; g.font = '800 20px ui-sans-serif, sans-serif'; g.fillStyle = '#ffd23f';
  g.fillText('ASS INVADERS', W - 28, 26);
  g.font = '600 12px ui-sans-serif, sans-serif'; g.fillStyle = '#9a93ab';
  g.fillText('they came. they farted. bring an umbrella.', W - 28, 50);
  g.textAlign = 'left';
}

function drawTitle(g) {
  g.fillStyle = 'rgba(4,7,14,0.82)'; g.fillRect(0, HUD_H, W, GROUND - HUD_H);
  g.textAlign = 'center';
  g.font = '900 74px ui-sans-serif, system-ui, sans-serif';
  g.lineWidth = 10; g.strokeStyle = '#1b1208';
  g.strokeText('ASS INVADERS', W / 2, 240); g.fillStyle = '#ffd23f'; g.fillText('ASS INVADERS', W / 2, 240);
  g.font = '600 20px ui-sans-serif, sans-serif'; g.fillStyle = '#c9c1d6';
  g.fillText(COLS * ROWS + ' arses march down. you have a plunger-toilet and four umbrellas.', W / 2, 286);   /* it said 55, the upstream 11x5 field, over an 8x3 one */
  g.font = '800 26px ui-monospace, monospace'; g.fillStyle = '#8ce05a';
  g.fillText('PRESS FIRE TO START', W / 2, 350);
  g.font = '600 16px ui-monospace, monospace'; g.fillStyle = '#9a93ab';
  g.fillText('arrows / A D  steer     SPACE  fire     P  pause     Q  quit', W / 2, 392);
  g.fillText('HIGH SCORE  ' + G.high, W / 2, 424);
  if (G.quitMsg) { g.fillStyle = '#ff7fb2'; g.fillText('back at the title — press fire to run again', W / 2, 462); }
  g.textAlign = 'left';
  /* the cast, so the screen is never empty */
  for (var r = 0; r < ROWS; r++) {
    var sp = buttSprite(ROW_CLASS[r], 0);
    for (var c = 0; c < COLS; c++) {
      g.globalAlpha = 0.35;
      g.drawImage(sp.cv, G.gx + c * CELL_W, G.gy + r * CELL_H, sp.w, sp.h);
    }
  }
  g.globalAlpha = 1;
}

/* the line the ranks are not allowed past. It stays invisible until they are
   within four drops of it, then it lights up and keeps lighting: losing a life
   to the ranks reaching you read as a bug ("nothing hit me") because the rule
   existed in the code and nowhere on screen. */
function dangerLine(c) {
  if (G.state !== 'playing' && G.state !== 'dying') return;
  var e = marchExtent();
  if (e.maxy === -Infinity) return;
  var near = clamp((e.maxy - (INVADE_Y - 120)) / 120, 0, 1);
  if (near <= 0) return;
  c.save();
  c.globalAlpha = 0.12 + 0.40 * near;
  c.strokeStyle = '#ff6a52';
  c.lineWidth = 2;
  c.setLineDash([12, 10]);
  c.lineDashOffset = -G.time * 26;
  c.beginPath(); c.moveTo(SIDE, INVADE_Y + 0.5); c.lineTo(W - SIDE, INVADE_Y + 0.5); c.stroke();
  if (near > 0.45) {
    c.setLineDash([]);
    c.font = '900 13px ui-monospace, monospace';
    c.textAlign = 'right';
    c.fillStyle = '#ff6a52';
    c.fillText('THE LINE', W - SIDE - 4, INVADE_Y - 8);
  }
  c.restore();
}

function render(c) {
  c.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (G.shake > 0) {
    var ts = G.time * 1000;
    c.translate(Math.sin(ts / 18) * G.shake * 9, Math.cos(ts / 21) * G.shake * 7);
  }
  c.drawImage(backdrop, 0, 0, W, H);

  /* litter first: it sits under everything */
  for (var i = 0; i < G.splats.length; i++) {
    var sp = G.splats[i];
    c.globalAlpha = Math.max(0, 1 - sp.t / 9);
    A.blit(c, A.splat(Math.min(3, (sp.t * 8) | 0)), sp.x - A.splat(0).w / 2, sp.y - A.splat(0).h / 2);
    c.globalAlpha = 1;
    if (sp.t > 1.1) {
      c.save(); c.translate(Math.sin(sp.t * 4.5) * 16, Math.cos(sp.t * 3.4) * 12);
      A.blit(c, A.fly(((sp.t * 13) | 0) % 2), sp.x + 20, sp.y - 26); c.restore();
    }
  }

  drawHud(c);
  dangerLine(c);

  for (var u = 0; u < G.umb.length; u++) drawUmbrella(c, G.umb[u]);

  /* the arses: real shading, clench/spread, a bit of jiggle, and the gas
     that propels them */
  for (var k = 0; k < G.inv.length; k++) {
    var o = G.inv[k];
    if (!o.alive) continue;
    var s = buttSprite(o.t, o.strain > 0 ? 2 : G.frame);
    var jx = 1 + 0.05 * Math.sin(G.time * 6.7 + o.j), jy = 1 - 0.05 * Math.sin(G.time * 6.7 + o.j);
    var pw = A.puff(0).w;
    A.blit(c, A.puff(((G.time * 8) | 0) % 3), o.x + s.w / 2 - pw / 2, o.y + s.h - 6, jx, jy);
    c.save(); c.translate(o.x + s.w / 2, o.y + s.h / 2); c.scale(jx, jy);
    c.fillStyle = 'rgba(4, 8, 16, 0.28)';
    c.beginPath(); c.ellipse(0, s.h * 0.48, s.w * 0.34, 6, 0, 0, Math.PI * 2); c.fill();
    c.drawImage(o.hitFlash > 0 && s.flashCv ? s.flashCv : s.cv, -s.w / 2, -s.h / 2, s.w, s.h);
    c.restore();
  }

  for (var b = 0; b < G.bombs.length; b++) {
    var bo = G.bombs[b], ps = A.poop(bo.k, 0);
    c.save(); c.translate(bo.x, bo.y + ps.h / 2); c.rotate(Math.sin(bo.t * 6) * 0.3);
    c.drawImage(ps.cv, -ps.w / 2, -ps.h / 2, ps.w, ps.h); c.restore();
  }

  for (var sh = 0; sh < G.shots.length; sh++) {
    var s2 = G.shots[sh];
    A.blit(c, A.plungerShot(), s2.x, s2.y);   /* one frame: nothing on a thrown object waves */
  }

  if (G.my.on) {
    var m = G.my.kind === 'berha' ? buttSprite('boss', 0) : goldToilet();
    c.drawImage(m.cv, G.my.x, G.my.y, m.w, m.h);
  }

  /* The bowl first, then the man on top of it. It used to be the other way
     round, and that is what made his lower half a cylinder: the prop carries a
     cistern lid (y 581-592) and a plunger barrel (y 573-602), and drawn last
     those two erase the whole middle of his torso no matter what is painted
     there. Seen from behind, a seated man hides the cistern with his back and
     sits down into the seat - so the porcelain goes down first. */
  var playerSprite = A.toilet(G.state === 'playing' && G.shots.length && ((G.time * 11) | 0) % 4 === 0 ? 1 : 0);
  if (G.state !== 'dying' || G.deathProg < 1) {
    A.blit(c, playerSprite, G.px - playerSprite.w / 2, GROUND - playerSprite.h - 4);
  }
  drawThrower(c);

  drawKiller(c);

  if (G.stink > 0) {
    for (var st = 0; st < 9; st++) {
      A.stink(c, 90 + st * 140, 150 + (st % 4) * 130, 60 + st * 8, G.time, Math.min(0.45, G.stink * 0.35));
    }
    c.fillStyle = 'rgba(140,224,90,' + Math.min(0.15, G.stink * 0.1) + ')';
    c.fillRect(-40, -40, W + 80, H + 80);
  }

  /* the flash is the blast's own light, and it goes under the debris so the
     fragments are still legible against it */
  if (G.flash > 0) {
    c.fillStyle = 'rgba(255,246,214,' + (0.55 * Math.min(1, G.flash / 0.22)).toFixed(3) + ')';
    c.fillRect(-40, -40, W + 80, H + 80);
  }

  for (var q2 = 0; q2 < G.shards.length; q2++) {
    var d = G.shards[q2];
    /* hold full opacity for the first half of the flight, then fade: shards that
       fade from the moment they appear look like they were never there */
    var hold = d.life * 0.5;
    var da = d.t <= hold ? 1 : Math.max(0, 1 - (d.t - hold) / (d.life - hold));
    c.save(); c.globalAlpha = da;
    c.translate(Math.round(d.x), Math.round(d.y));
    if (d.rot) c.rotate(d.rot);
    c.drawImage(d.cv, d.sx, d.sy, d.sw, d.sh, -d.w / 2, -d.h / 2, d.w, d.h);
    c.restore();
  }

  for (var pr = 0; pr < G.parts.length; pr++) {
    var pt2 = G.parts[pr], pa = Math.max(0, 1 - pt2.t / pt2.life);
    c.save(); c.globalAlpha = pa;
    c.fillStyle = pt2.col; c.strokeStyle = '#1b1208'; c.lineWidth = 1.6;
    c.beginPath(); c.arc(pt2.x, pt2.y, pt2.r * pa, 0, Math.PI * 2); c.fill(); c.stroke();
    c.restore();
  }

  for (var w = 0; w < G.words.length; w++) {
    var wd = G.words[w], p = wd.t / 1.0;
    c.save(); c.globalAlpha = Math.max(0, 1 - p);
    c.translate(wd.x, wd.y - p * 40); c.rotate(Math.sin(p * 8) * 0.05);
    c.font = '900 40px ui-sans-serif, system-ui, sans-serif'; c.textAlign = 'center';
    c.lineWidth = 8; c.strokeStyle = '#1b1208'; c.strokeText(wd.txt, 0, 0);
    c.fillStyle = wd.col; c.fillText(wd.txt, 0, 0); c.restore();
  }
  c.textAlign = 'center';
  if (G.state === 'ready') {
    c.font = '900 46px ui-monospace, monospace'; c.lineWidth = 8; c.strokeStyle = '#1b1208';
    c.strokeText('READY', W / 2, 330); c.fillStyle = '#ffd23f'; c.fillText('READY', W / 2, 330);
  } else if (G.state === 'paused') {
    c.font = '900 46px ui-monospace, monospace'; c.fillStyle = '#8ce05a';
    c.fillText('PAUSED', W / 2, 330);
  } else if (G.state === 'gameover') {
    c.font = '900 60px ui-sans-serif, sans-serif'; c.lineWidth = 10; c.strokeStyle = '#1b1208';
    c.strokeText('WIPE OUT', W / 2, 300); c.fillStyle = '#ff7fb2'; c.fillText('WIPE OUT', W / 2, 300);
    c.font = '700 22px ui-monospace, monospace'; c.fillStyle = '#c9c1d6';
    c.fillText('score ' + G.score + '   high ' + G.high + '   wave ' + G.wave, W / 2, 344);
    c.fillStyle = '#8ce05a'; c.fillText('press fire to run it back', W / 2, 382);
  }
  c.textAlign = 'left';
  if (G.state === 'title') drawTitle(c);
}

/* -------------------------------------------------------------- 13. input */
var IS_TEST_MODE = (function () {
  try { return /selftest|stress|input|render|layout|demo|quit|probe/.test((global.location.hash || '').replace('#', '')); }
  catch (e) { return false; }
})();

function startIfIdle() {
  /* Same lesson the 256x320 build learned the hard way: "PRESS START" is
     cabinet language. A keyboard has no START, and if the first arrow a
     player presses does nothing the build reads as broken. So any game
     key starts the run, and a steering press is kept: the fire press that
     starts a run does not also throw (fire() waits for PLAYING), which is the
     point — you never lose a plunger to the press that only meant to start. */
  if (G.state !== 'title' && G.state !== 'gameover' && G.state !== 'quit') return false;
  G.quitMsg = false;
  newGame(); G.state = 'ready'; G.timer = T_READY;
  return true;
}

function act(a, up) {
  switch (a) {
    case 'start':
      S2.resume(); S1.resume();
      if (startIfIdle()) break;
      if (G.state === 'playing') G.state = 'paused';
      else if (G.state === 'paused') G.state = 'playing';
      break;
    case 'pause':
      if (G.state === 'playing') G.state = 'paused';
      else if (G.state === 'paused') G.state = 'playing';
      break;
    case 'fire':
      if (!up) { S2.resume(); S1.resume(); startIfIdle(); fire(); }
      break;
    case 'left':  if (!up) { G.keysSeen++; startIfIdle(); } G.keyL = !up; break;
    case 'right': if (!up) { G.keysSeen++; startIfIdle(); } G.keyR = !up; break;
    case 'restart': newGame(); G.state = 'ready'; G.timer = T_READY; break;
    /* G on the title screen used to set off the whole nine-voice group fart and
       shake an empty field */
    case 'group': if (G.state === 'playing') { groupFart(); G.shake = 0.5; } break;
    case 'quit':
      saveHigh();
      G.quitMsg = true; G.state = 'title'; G.demo = false;
      G.keyL = G.keyR = false; G.shots.length = 0; G.bombs.length = 0;
      G.my.on = false; resetPositions();   /* else a golden toilet hangs frozen mid-screen over the title */
      /* A browser tab cannot close itself, so "quit" means "back to the title
         screen" — which is also what the on-screen button and #quit now prove
         by clicking the real control. */
      break;
    default: break;
  }
}

var KEYS = {
  ArrowLeft: 'left', KeyA: 'left', Numpad4: 'left',
  ArrowRight: 'right', KeyD: 'right', Numpad6: 'right',
  Space: 'fire', Numpad5: 'fire', Enter: 'start', NumpadEnter: 'start',
  KeyP: 'pause', KeyR: 'restart', KeyQ: 'quit', Escape: 'quit', KeyG: 'group'
};
/* Not every input source reports a physical code. IMEs, on-screen keyboards,
   some webview engines and automation tools hand over only the key name (and
   sometimes legacy names like "Left"), so match on that too — code wins when
   both are there, which keeps the layout-independent bindings intact. */
var KEY_NAMES = {
  arrowleft: 'left', left: 'left', arrowright: 'right', right: 'right',
  a: 'left', d: 'right',
  ' ': 'fire', spacebar: 'fire', enter: 'start', return: 'start',
  p: 'pause', r: 'restart', q: 'quit', esc: 'quit', escape: 'quit', g: 'group'
};
/* Key names that mean what they say, whatever the layout. Over a remote
   desktop or through an input method the reported "physical code" can be any
   other key on the board, so when a name like this arrives it decides on its
   own. Letters are deliberately absent: on AZERTY the key in the WASD spot
   prints "q", and that has to steer, never quit. */
var NAMED_KEY = {
  arrowleft: 1, left: 1, arrowright: 1, right: 1, arrowup: 1, arrowdown: 1,
  up: 1, down: 1, ' ': 1, spacebar: 1, enter: 1, return: 1, esc: 1, escape: 1
};
/* Last resort when neither code nor name says anything usable: the legacy
   keyCode, which X11, IME and remote-desktop layers keep getting right. */
var KEY_CODES = {
  37: 'left', 39: 'right', 65: 'left', 68: 'right', 32: 'fire', 13: 'start',
  80: 'pause', 82: 'restart', 81: 'quit', 27: 'quit', 71: 'group'
};
function keyAction(e) {
  var name = String(e.key || '').toLowerCase();
  var byCode = KEYS[e.code];
  var byName = KEY_NAMES[name];
  if (NAMED_KEY[name]) return byName || null;
  if (byCode) return byCode;
  if (byName) return byName;
  return KEY_CODES[e.keyCode] || null;
}
function isArrowKey(e) {
  var n = String(e.key || '').toLowerCase();
  return n === 'arrowleft' || n === 'arrowright' || n === 'arrowup' || n === 'arrowdown' ||
         n === 'left' || n === 'right' || n === 'up' || n === 'down';
}

function bindInput() {
  try {
    global.addEventListener('keydown', function (e) {
      var a = keyAction(e);
      if (!a) { if (isArrowKey(e)) e.preventDefault(); return; }
      /* a Tab-focused pad button is activated by Enter/Space, and only if
         nobody swallows that keypress. */
      if (a === 'fire' || a === 'start') {
        var t = e.target;
        if (t && t.tagName === 'BUTTON' && t.hasAttribute && t.hasAttribute('data-act')) return;
      }
      e.preventDefault();
      act(a, false);
    }, true);
    global.addEventListener('keyup', function (e) {
      var a = keyAction(e);
      if (!a) { if (isArrowKey(e)) e.preventDefault(); return; }
      e.preventDefault();
      if (a === 'left' || a === 'right') act(a, true);
    }, true);
    /* A key let go while another program had the focus never sends its keyup,
       so drop every held key the moment this window stops seeing keys. */
    function releaseHeld() { G.keyL = false; G.keyR = false; }
    global.addEventListener('blur', releaseHeld);
    try {
      document.addEventListener('visibilitychange', function () { if (document.hidden) releaseHeld(); });
    } catch (e) {}
    if (canvas) {
      canvas.addEventListener('pointerdown', function (e) {
        S2.resume(); S1.resume();
        if (G.state === 'title' || G.state === 'gameover' || G.state === 'quit') act('start');
        else { steerTo(e); act('fire'); }
      });
      canvas.addEventListener('pointermove', function (e) {
        if (e.buttons) steerTo(e);
      });
      canvas.addEventListener('touchstart', function () { S2.resume(); S1.resume(); }, { passive: true });
    }
    var pad = document.getElementById('pad');
    if (pad) {
      var btns = pad.querySelectorAll('button');
      for (var i = 0; i < btns.length; i++) {
        (function (b) {
          var a = b.getAttribute('data-act');
          b.addEventListener('pointerdown', function (e) { e.preventDefault(); act(a, false); });
          b.addEventListener('pointerup', function (e) { e.preventDefault(); act(a, true); b.blur(); });
          b.addEventListener('pointerleave', function () { act(a, true); });
          b.addEventListener('pointercancel', function () { act(a, true); });
          b.addEventListener('click', function (e) { e.preventDefault(); if (!e.detail) act(a, false); b.blur(); });
        })(btns[i]);
      }
    }
    /* The two buttons a mouse user actually sees — pause and quit — are NOT
       inside #pad, and #pad itself is hidden under (pointer: fine). So the
       only pause/quit on a desktop were two buttons nothing had ever bound:
       clicking them did nothing at all, measured as state staying 'playing'.
       Bind them on click only: the pad's pointerdown+pointerup pair would
       pause and unpause inside one press. */
    var barBtns = document.querySelectorAll('#bar button[data-act]');
    for (var bb2 = 0; bb2 < barBtns.length; bb2++) {
      (function (b) {
        if (b.closest && b.closest('#pad')) return;      /* the pad already owns those */
        var a2 = b.getAttribute('data-act');
        b.addEventListener('click', function (e) { e.preventDefault(); act(a2); b.blur(); });
      })(barBtns[bb2]);
    }
    var mute = document.getElementById('mute');
    if (mute) {
      var initMuted = loadMuted();
      if (initMuted) { S2.setMuted(true); S1.setMuted(true); G.muted = true; mute.textContent = 'sound off'; }
      mute.addEventListener('click', function () {
        var m = !(S2.isMuted() || S1.isMuted());
        S2.setMuted(m); S1.setMuted(m); G.muted = m;
        saveMuted(m);
        mute.textContent = m ? 'sound off' : 'sound on';
      });
    }
  } catch (e) {}
}
function steerTo(e) {
  /* measured: a drag on the canvas while state was 'paused' moved px from 640
     to 1217 — free repositioning during a pause, a death, or the title. Only
     steer when you are in play (or lining up during the READY beat). */
  if (G.state !== 'playing' && G.state !== 'ready') return;
  var b = canvas.getBoundingClientRect();
  if (!b.width) return;
  G.px = clamp((e.clientX - b.left) * (W / b.width), SIDE + PLAYER_BOX_W / 2, W - SIDE - PLAYER_BOX_W / 2);
}

/* ----------------------------------------------------- 14. self test modes */
function setResult(txt) {
  try { document.title = txt; } catch (e) {}
}
function runSelfTest() {
  /* one fixed, seeded run that touches every mechanic */
  seedRng(0x5eed); G.muted = true; S2.setMuted(true); S1.setMuted(true);
  var log = [], fail = [];
  newGame(); G.state = 'ready'; G.timer = T_READY; G.high = 0;
  var x0 = G.px; G.keyL = true; simulate(0.5);
  if (G.px < x0) log.push('moved=' + (x0 - G.px).toFixed(1)); else fail.push('player did not move');
  G.keyL = false;
  G.state = 'playing'; G.timer = 0;
  var steps0 = G.beat, gx0 = G.gx;
  simulate(2.0);
  if (G.gx !== gx0 || G.beat !== steps0) log.push('march=' + (G.beat - steps0) + ' dir=' + G.gdir + ' drop=' + G.gy);
  else fail.push('formation did not march');
  /* aim at an arse and kill it. The march is held still for this one
     measurement: a TP stream travels straight up, and over the half a
     second of flight the rank would have slid a whole cell across it.
     The target has to be the FRONT rank of its column — the ranks behind
     it are shielded, which is the whole point of the formation. */
  var ranks = lowestArses();
  var target = null;
  for (var ri = 0; ri < ranks.length; ri++) {
    var re = extentOf(ranks[ri]);
    if (laneClearAt(re.cx)) { target = ranks[ri]; break; }   /* not straight into our own cover */
  }
  if (!target && ranks.length) target = ranks[0];
  if (target) {
    G.state = 'playing'; G.timer = 0;                       /* the bomb phase may have killed us */
    G.px = extentOf(target).cx; G.shots.length = 0; G.bombs.length = 0;
    G.noBombs = true; G.noMarch = true;
    fire();
    var alive0 = G.alive;
    for (var f = 0; f < 120 && G.alive === alive0; f++) simulate(DT);
    /* no ++ here: the kill already counted itself in updateShots, and this line
       was inflating the selftest's own kills= figure by one per shot */
    if (G.alive < alive0) { log.push('kill=+' + ROW_SCORE[target.row]); }
    else fail.push('a shot never killed an arse');
    G.noMarch = false;
  } else fail.push('no arse to shoot');
  /* bombs: front rank lets go */
  G.noBombs = false; G.bombs.length = 0;
  for (var b = 0; b < 400 && !G.bombs.length; b++) simulate(DT);
  if (G.bombs.length) log.push('bombs=' + G.bombs.length); else fail.push('no poop was dropped');
  /* cover: a blast punches cloth out of an umbrella */
  var u = G.umb[0], before = umbTotal(u);
  blastUmbrella(u, u.x + u.w / 2, u.y + u.h * 0.3, 20);
  if (umbTotal(u) < before) log.push('cloth-=' + (before - umbTotal(u))); else fail.push('blast left the cloth intact');
  /* dying and game over: three lives, three deaths, and the third one is the
     last one — the row never sits empty while you are still playing */
  G.state = 'playing'; killPlayer('bomb');
  for (var d = 0; d < 200 && G.state === 'dying'; d++) simulate(DT);
  log.push('lives=' + G.lives);
  for (var g2 = 0; g2 < 8 && G.state !== 'gameover'; g2++) {
    G.state = 'playing'; killPlayer('bomb');
    for (var q = 0; q < 200 && G.state === 'dying'; q++) simulate(DT);
  }
  log.push('end=' + G.state + ' high=' + G.score);
  if (G.state !== 'gameover') fail.push('never reached game over');
  G.muted = false; S2.setMuted(false); S1.setMuted(false);
  setResult(fail.length
    ? 'ASS INVADERS [SELFTEST FAIL ' + fail.join('; ') + '] log=' + log.join(' ')
    : 'ASS INVADERS [SELFTEST OK ' + log.join(' ') + ']');
}

function runStress() {
  seedRng(0xBEEF); S2.setMuted(true); S1.setMuted(true);
  newGame(); G.state = 'ready'; G.timer = 0.2;
  var states = {}, deaths = 0, waves = 0, err = null, poopN = 0, rushN = 0, zeroRow = 0;
  try {
    for (var f = 0; f < 9000; f++) {
      if (G.state === 'gameover') { newGame(); G.state = 'ready'; G.timer = 0.2; }
      if (G.state === 'ready') G.timer = Math.min(G.timer, 0.2);
      if (G.state === 'playing') autopilot();
      var prevLives = G.lives, prevWave = G.wave, prevPoop = G.deaths.poop, prevRush = G.deaths.rush;
      simulate(DT);
      states[G.state] = (states[G.state] || 0) + 1;
      if (G.lives < prevLives) deaths++;
      if (G.deaths.poop > prevPoop) poopN++;
      if (G.deaths.rush > prevRush) rushN++;
      if (G.wave > prevWave) waves++;
      /* the LIVES row is a readout, so a playable state with no lives in it is
         a lie on screen whatever the state machine says */
      if (G.lives === 0 && (G.state === 'playing' || G.state === 'ready' || G.state === 'waveclear')) zeroRow++;
    }
  } catch (e) { err = String(e && e.message || e); }
  var ok = !err && G.score > 0 && waves > 0 && G.lives <= MAX_LIVES && G.lives >= 0 && !zeroRow &&
           G.inv.length === TOTAL && poopN + rushN === deaths;
  S2.setMuted(false); S1.setMuted(false);
  setResult('ASS INVADERS [' + (ok ? 'STRESS OK' : 'STRESS FAIL') + '] score=' + G.score +
    ' wave=' + G.wave + ' lives=' + G.lives + ' state=' + G.state + ' alive=' + G.alive +
    ' shots=' + G.shotsFired + ' kills=' + G.shotsKilled + ' waves=' + waves +
    ' deaths=' + deaths + ' {poop=' + poopN + ' rush=' + rushN + '}' + ' zerorow=' + zeroRow +
    ' {ready=' + (states.ready || 0) + ' playing=' + (states.playing || 0) + ' dying=' + (states.dying || 0) +
    ' waveclear=' + (states.waveclear || 0) + ' gameover=' + (states.gameover || 0) + '}' +
    (err ? ' ERR ' + err : ''));
}

/* pixel probe: proves the visual layer really paints on this machine */
function runRenderTest() {
  var probe = document.createElement('canvas');
  probe.width = W; probe.height = H;
  var pc = probe.getContext('2d');
  if (!pc || typeof pc.getImageData !== 'function') { setResult('ASS INVADERS [RENDER SKIP no getImageData]'); return; }
  G.state = 'playing'; G.timer = 0;
  /* probe at 1:1 so the pixel census means the same thing on a retina panel */
  var dpr0 = DPR; DPR = 1;
  render(pc);
  DPR = dpr0;
  var d = pc.getImageData(0, 0, W, H).data;
  var n = { dark: 0, skin: 0, green: 0, gold: 0, blue: 0, cloth: 0 };
  for (var i = 0; i < d.length; i += 4) {
    var r = d[i], g = d[i + 1], b = d[i + 2], a = d[i + 3];
    if (a < 40) continue;
    var lum = 0.299 * r + 0.587 * g + 0.114 * b;
    if (lum < 40) n.dark++;
    else if (r > 140 && g > 70 && b < 170 && r > b + 30) n.skin++;
    if (g > 190 && r < 180 && b < 130) n.green++;
    if (r > 210 && g > 160 && b < 110) n.gold++;
    if (b > 150 && b > r + 40) n.blue++;
  }
  var ok = n.skin > 4000 && n.dark > 20000 && (n.gold + n.blue) > 200;
  setResult('ASS INVADERS [' + (ok ? 'RENDER OK' : 'RENDER FAIL') + '] surface=' + W + 'x' + H +
    ' dark=' + n.dark + ' skin=' + n.skin + ' green=' + n.green + ' gold=' + n.gold + ' blue=' + n.blue);
}

/* the canvas must keep its 16:9 shape and stay on screen at any window size */
function runLayoutTest() {
  var el = document.getElementById('stage');
  var ok = true, v = [];
  if (!el) { setResult('ASS INVADERS [LAYOUT FAIL no canvas]'); return; }
  var rect = el.getBoundingClientRect();
  if (document.documentElement.scrollWidth > global.innerWidth + 2) {
    ok = false; v.push('H-OVERFLOW ' + (document.documentElement.scrollWidth - global.innerWidth) + 'px');
  }
  if (document.documentElement.scrollHeight > global.innerHeight + 2) {
    ok = false; v.push('V-OVERFLOW ' + (document.documentElement.scrollHeight - global.innerHeight) + 'px');
  }
  var ratio = rect.width / rect.height;
  if (Math.abs(ratio - W / H) > 0.02) { ok = false; v.push('RATIO ' + ratio.toFixed(3)); }
  if (rect.width < 2) { ok = false; v.push('ZERO-SIZED'); }
  v.push('vp=' + global.innerWidth + 'x' + global.innerHeight,
         'board=' + Math.round(rect.width) + 'x' + Math.round(rect.height),
         'ratio=' + ratio.toFixed(3), 'dpr=' + DPR);
  setResult('ASS INVADERS [' + (ok ? 'LAYOUT OK' : 'LAYOUT FAIL') + '] ' + v.join(' '));
}

/* A viewing rig for the one event you cannot reach without playing to wave 5:
   BIG BERHA arrives, takes a plunger, and comes apart, every 4.2 s, forever.
   Open assinvaders.html#boom and click once (a browser will not let a page make
   noise until you do) and the whole blast - flash, 41 fragments, stink and the
   six-layer detonation - plays in a loop. Not a test: the title is stamped so
   test/fork-test.sh can tell the blast actually happened. */
function runBoom() {
  G.noBombs = true; G.noMarch = true; G.demo = false; G.state = 'playing';
  var s = buttSprite('boss', 0), rounds = 0;
  function blast() {
    G.my.on = true; G.my.kind = 'berha'; G.my.dir = 1; G.my.bonus = 500;
    G.my.x = W / 2 - s.w / 2; G.my.y = MYSTERY_Y;
    G.shots.length = 0;
    /* one plunger placed where the flyby will be on the next frame, so the
       game's own collision code does the killing rather than this rig */
    G.shots.push({ x: G.my.x + s.w / 2 - 6, y: G.my.y + s.h - 4, vy: -stepInterval(), t: 0 });
    rounds++;
    setTimeout(function () {
      setResult('ASS INVADERS [BOOM OK round=' + rounds + ' shards=' + G.shards.length +
        ' stink=' + G.stink.toFixed(1) + ']');
    }, 250);
  }
  blast();
  setInterval(blast, 4200);
}

/* input-state mirror for the CDP keyboard harness */
function runProbe() {
  G.probe = true;
  setInterval(function () {
    setResult('ASS INVADERS [PROBE state=' + G.state + ' px=' + Math.round(G.px) +
      ' L=' + (G.keyL ? 1 : 0) + ' R=' + (G.keyR ? 1 : 0) + ' seen=' + G.keysSeen + ']');
  }, 120);
}

/* ---------------------------------------------------------- 15. bootstrap */
var hash = (function () { try { return (global.location.hash || '').replace('#', ''); } catch (e) { return ''; } })();

function boot() {
  canvas = document.getElementById('stage');
  if (!canvas) { setResult('ASS INVADERS [BOOT FAIL no canvas]'); return; }
  DPR = Math.min(2, global.devicePixelRatio || 1);
  canvas.width = W * DPR; canvas.height = H * DPR;
  ctx = canvas.getContext('2d');
  if (!ctx) { setResult('ASS INVADERS [BOOT FAIL no 2d context]'); return; }
  ctx.imageSmoothingEnabled = true;
  backdrop = bakeBackdrop();
  G.high = loadHigh();
  newWave();                                   /* the title screen shows the cast */
  bindInput();
  /* one audio graph for the whole game: the synthesised layers join the sample
     player's context and bus, so the compressor hears every fart at once
     instead of two contexts ducking independently and summing raw at the device */
  var busNode = S2.sink ? S2.sink() : null;
  if (busNode && S1.attach) S1.attach(S2.context(), busNode);
  S2.load().then(function (ok) {
    /* Say where the sound is coming from. This is the difference between the
       two builds that a player can actually notice - the shipped page carries
       the nine recordings inside it, the dev build fetches them, and a fetch
       from a file:// page is refused. Every other sound (the plunger, the
       flush, the UI) is synthesised from code and is identical either way, so
       a dev page opened by double-clicking plays everything except the farts
       as real recordings, and there is nothing on screen to explain it unless
       this line does. */
    var el = document.getElementById('audio-state');
    if (!el) return;
    if (ok) {
      el.textContent = S2.files().length + ' CC0 recordings' +
        (global.SFX_EMBED ? ' in the page' : ' from assets/sfx/');
    } else {
      el.textContent = 'samples unavailable — synthesis' +
        (location.protocol === 'file:' ? ' · this dev build needs a server: npm run dev' : '');
    }
  });

  if (hash === 'selftest') runSelfTest();
  else if (hash === 'stress') runStress();
  else if (hash === 'render') runRenderTest();
  else if (hash === 'layout') setTimeout(runLayoutTest, 300);
  else if (hash === 'quit') {
    /* this verdict used to say button=ok while never touching a button: it
       called act('quit') itself. Press the actual on-screen control, and
       report which route was taken. */
    var qb = document.querySelector('#bar button[data-act="quit"]');
    if (qb) qb.click(); else act('quit');
    setResult('ASS INVADERS [QUIT OK button=' + (qb ? 'clicked' : 'act') + ' state=' + G.state +
      ' score=' + G.score + ' high=' + G.high + ']');
  }
  else if (hash === 'probe') runProbe();
  else if (hash === 'boom') runBoom();
  else if (hash === 'demo') { G.demo = true; act('fire'); }   /* start the run: a screenshot should show play, not the title */

  var last = 0;
  function frame(ts) {
    var dt = Math.min(0.033, (ts - last) / 1000 || DT); last = ts;
    if (G.demo && G.state === 'playing') autopilot();
    if (hash !== 'selftest' && hash !== 'stress' && hash !== 'render') {
      simulate(dt);
      render(ctx);
      /* one arse sprite per idle frame, so the shading bill never comes due
         during play: title and ready are the only states with nothing riding
         on the frame */
      if (G.state === 'title' || G.state === 'ready') warmSprites();
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  /* hooks for the harnesses (and nothing else uses them) */
  global.ASS = {
    G: G, W: W, H: H, DPR: DPR, cv: canvas, ctx: function () { return ctx; },
    GROUND: GROUND, PLAYER_Y: PLAYER_Y, INVADE_Y: INVADE_Y, PT: PT,
    PBOX_W: PLAYER_BOX_W, PBOX_H: PLAYER_BOX_H, FIG_H: FIG_H, THROW_T: THROW_T, STRAIN: STRAIN,
    backdrop: function () { return backdrop; },
    /* the tool writes the master from this at scale 1; the game calls it with
       the window's own DPR, and the loader decides which sky ends up on it */
    bakeBackdrop: bakeBackdrop, BACKDROP_KEY: BACKDROP_KEY,
    simulate: simulate, render: render,
    newGame: newGame, newWave: newWave, fire: fire, act: act, autopilot: autopilot,
    seedRng: seedRng, umbTotal: umbTotal, blastUmbrella: blastUmbrella, umbrellaAt: umbrellaAt,
    UMB_X: UMB_X, UMB_ROWS: UMB_ROWS, UMB_COLS: UMB_COLS, UMB_INVERT_AT: UMB_INVERT_AT,
    LIFE_START: LIFE_START, MAX_LIVES: MAX_LIVES, waveCleared: waveCleared,
    laneClearAt: laneClearAt, lowestArses: lowestArses, stepInterval: stepInterval,
    extentOf: extentOf, buttSprite: buttSprite, goldToilet: goldToilet,
    groupFart: groupFart, saveHigh: saveHigh,
    disintegrate: disintegrate, boomSfx: boomSfx,
    SHARD_COLS: SHARD_COLS, SHARD_ROWS: SHARD_ROWS,
    /* how much of a world-space box differs from the bare backdrop: proof that
       an entity really paints, not just that it exists in the state */
    inkAt: function (x, y, w, h) {
      x = Math.max(0, Math.round(x)); y = Math.max(0, Math.round(y));
      w = Math.round(w); h = Math.round(h);
      if (!ctx || !backdrop || w <= 0 || h <= 0) return 0;
      /* both reads are rect-relative, so the same index addresses both */
      var cur = ctx.getImageData(x * DPR, y * DPR, w * DPR, h * DPR).data;
      var bg = backdrop.getContext('2d').getImageData(x * DPR, y * DPR, w * DPR, h * DPR).data;
      var n = 0, tot = cur.length / 4;
      for (var i = 0; i < cur.length; i += 4) {
        if (Math.abs(cur[i] - bg[i]) + Math.abs(cur[i + 1] - bg[i + 1]) + Math.abs(cur[i + 2] - bg[i + 2]) > 40) n++;
      }
      return tot ? +(n / tot).toFixed(3) : 0;
    }
  };
}

/* The sprites come from PNGs when they are there and from the shader when they
   are not, and either way they are decoded before the first frame: the loader
   asked for them at module load, so this only waits for loads already started.
   Booting on it means no arse is ever drawn as a placeholder. */
function start() {
  (global.ASSETS ? global.ASSETS.ready() : Promise.resolve()).then(boot);
}
if (document.readyState === 'complete' || document.readyState === 'interactive') start();
else document.addEventListener('DOMContentLoaded', start);
})(typeof window !== 'undefined' ? window : globalThis);
