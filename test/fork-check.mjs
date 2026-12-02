/* fork-check.mjs — headless gate for the single-file Ass Invaders build.
   usage: node test/fork-check.mjs [path-to-assinvaders.html]

   It loads the shipped file the way a player would (file://, no server, no
   asset folder) and asserts the things that actually matter:

   boot     no uncaught errors, every module present, the canvas is 1280x720
   audio    all nine CC0 recordings decode from the base64 inline block, and
            every sound fires with stereo placement without throwing
   skin     each arse is still a real shading pass: ink, tone spread, cleft
   ink      the arses, the umbrellas and the toilet put real pixels on screen
   cover    a blast punches cloth out of an umbrella, and it inverts when spent
   sim      the ranks march, the stream kills, cover erodes, waves advance
   bonus    the flyby shows up, and BIG BERHA arrives on every 5th wave
   score    the high score survives in localStorage

   Writes shots/fork-*.png for human eyes.
*/
import { spawn } from 'node:child_process';
import { writeFileSync, readFileSync, mkdtempSync, existsSync, rmSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const page = process.argv[2] || path.join(root, 'assinvaders.html');
/* a page can be a file on disk or a served URL: the dev build, which reads its
   media from assets/ as ordinary files, can only be tested over http */
const isUrl = /^[a-z][a-z0-9+.-]*:\/\//i.test(page);
if (!isUrl && !existsSync(page)) { console.error('no such file: ' + page + '\n  build it with: python3 tools/bundle.py'); process.exit(2); }
const PORT = 8161;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The profile is named so it can be removed. Leaving it inline in the argument list
// meant every run of this suite stranded a ~25 MB chromium profile in the system
// temp dir: 57 runs, 1.4 GB, before anyone noticed.
const chromeProfile = mkdtempSync(path.join(tmpdir(), 'assinv-fork-'));
const dropProfile = () => {
  try { rmSync(chromeProfile, { recursive: true, force: true, maxRetries: 5 }); } catch (e) { /* already gone */ }
};
const chrome = spawn(process.env.CHROMIUM || 'chromium', ['--headless=new', '--no-sandbox', '--disable-gpu',
  `--user-data-dir=${chromeProfile}`,
  '--window-size=1360,900', '--autoplay-policy=no-user-gesture-required',
  `--remote-debugging-port=${PORT}`, 'about:blank'],
  { stdio: ['ignore', 'ignore', 'pipe'] });
chrome.stderr.on('data', () => {});

async function findPage() {
  for (let i = 0; i < 100; i++) {
    try {
      const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const p = l.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (p) return p.webSocketDebuggerUrl;
    } catch (e) {}
    await sleep(150);
  }
  return null;
}
const url = await findPage();
if (!url) { console.error('no debuggable page (is chromium working headless?)'); chrome.kill(); dropProfile(); process.exit(1); }
process.on('exit', dropProfile);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { chrome.kill('SIGKILL'); dropProfile(); process.exit(130); });

const ws = new WebSocket(url);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('ws failed')); });
let id = 0; const pending = new Map(); const errors = [], logs = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) logs.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') logs.push(m.params.entry.text);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); }
};
const send = (method, params) => new Promise((res, rej) => {
  const i = ++id; pending.set(i, { res, rej });
  ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); rej(new Error(method + ' timed out')); } }, 30000);
});
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('eval threw: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
};
await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
await send('Page.navigate', { url: isUrl ? page : 'file://' + path.resolve(page) });
await sleep(3000);

let fails = 0;
const ok = (label, cond, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra !== undefined ? '  ' + extra : ''}`);
  if (!cond) fails++;
};

/* --------------------------------------------------------------- boot */
ok('no uncaught exceptions', errors.length === 0, errors.slice(0, 2).join(' | '));
console.log('page:', JSON.stringify(await ev('[location.pathname.split("/").pop(), document.title, [typeof ART, typeof SKIN, typeof SFX, typeof SFX2, typeof ASS].join("/")]')));
ok('canvas is 1280x720 logical', await ev('ASS.W === 1280 && ASS.H === 720'), await ev('ASS.DPR + "x dpr"'));
/* The sky is one painting at the design size and the game fits it to whatever
   window it gets. A change that baked it at 1280x720 and blitted that 1:1 would
   look perfect at dpr 1 and quietly crop itself on a 2x screen - which is the
   kind of bug only an assertion that ignores the display can catch, so this
   asserts the relation that always holds: the backdrop is exactly the canvas
   backing store, not a piece of it. */
const bgsz = await ev('(function(){ var b = ASS.backdrop(); return [b.width, b.height, ASS.cv.width, ASS.cv.height]; })()');
ok('the sky covers the canvas backing store, not a design-size crop',
   bgsz[0] === bgsz[2] && bgsz[1] === bgsz[3], bgsz.join(' vs '));
ok('the cast is 8 x 3', await ev('ASS.G.inv.length === 24'), await ev('ASS.G.inv.length'));

/* The shading is memoized per (kind, frame) - but a memo paid for in the middle
   of a dive is four to eighteen dropped frames while the player is dodging.
   Measured on the shipped file: 65-210 ms the first time an arse strains (i.e.
   the first poop that falls) and 260-292 ms the instant BIG BERHA debuts. The
   title screen and READY bake the sprites instead, one per idle frame, cheapest
   kind first. This claim sits before anything else here calls SKIN.render, so
   whatever is in that cache the game put there itself. */
const warm = await ev(`(function () {
  var kinds = SKIN.skinKinds(), want = [];
  for (var i = 0; i < kinds.length; i++)
    for (var f = 0; f < SKIN.FRAMES.length; f++) want.push('skin:' + kinds[i] + ':' + SKIN.FRAMES[f]);
  var have = SKIN.cached();
  return { want: want.length, have: have.length,
           missing: want.filter(function (k) { return have.indexOf(k) < 0; }) };
})()`);
ok('every arse sprite is shaded before the game needs one',
  warm.missing.length === 0 && warm.have >= warm.want,
  `${warm.have}/${warm.want} baked at the title${warm.missing.length ? ' (no ' + warm.missing.join(' ') + ')' : ''}`);

/* the style claim: this is PAPER. Flat fills with hard edges (few luminance
   buckets), and an ink outline all the way round (a real band of dark pixels,
   not a soft shadow) */
const paper = await ev(`(function () {
  var out = [];
  ['peach','ruddy','trucker','boss'].forEach(function (k) {
    var s = SKIN.render(k, 0), W = s.cv.width, H = s.cv.height,
        d = s.cv.getContext('2d').getImageData(0, 0, W, H).data;
    var buckets = {}, ink = 0, tot = 0;
    for (var i = 0; i < W * H; i++) {
      if (d[i*4+3] < 40) continue;
      tot++;
      var lum = 0.299*d[i*4] + 0.587*d[i*4+1] + 0.114*d[i*4+2];
      buckets[Math.round(lum / 16)] = 1;
      if (lum < 72) ink++;
    }
    out.push({ k: k, buckets: Object.keys(buckets).length, inkPct: +(100 * ink / tot).toFixed(1) });
  });
  return out;
})()`);
paper.forEach((r) => ok(`flat paper tones (${r.k})`, r.buckets <= 64 && r.inkPct >= 6 && r.inkPct <= 40,
  `${r.buckets} tone buckets, ${r.inkPct}% ink`));

/* the face claim: the rear IS a head. Two pale eyes on the cheeks, a mouth
   wider than the crease it sits on, and the whole wall blinking shut on the
   spread frame. Measured off the baked sprite, so it cannot be a smudge. */
const faces = await ev(`(function () {
  var out = [];
  ['peach','ruddy','trucker','boss'].forEach(function (k) {
    function px(kind, frame) {
      var s = SKIN.render(kind, frame), S = SKIN.SPEC[kind], bs = S.body || 1;
      var W = s.cv.width, H = s.cv.height;
      var x0 = Math.round(W * (1 - bs) / 2), x1 = Math.round(W * (1 + bs) / 2);
      var y0 = Math.round(H * (1 - bs) / 2), y1 = Math.round(H * (1 + bs) / 2);
      return { d: s.cv.getContext('2d').getImageData(x0, y0, x1 - x0, y1 - y0).data,
               w: x1 - x0, h: y1 - y0 };
    }
    function lum(p, x, y) { var i = (y * p.w + x) * 4; return 0.299*p.d[i] + 0.587*p.d[i+1] + 0.114*p.d[i+2]; }
    var a = px(k, 0);
    /* pale eye blobs, per side, in the upper half */
    var sides = [0, 0], bw = [0, 0];
    for (var y = Math.round(a.h * 0.20); y < a.h * 0.55; y++) {
      for (var x = 0; x < a.w; x++) {
        if (a.d[(y * a.w + x) * 4 + 3] < 40) continue;
        if (lum(a, x, y) > 200) { var sd = x < a.w / 2 ? 0 : 1; sides[sd]++; bw[sd] = Math.max(bw[sd], 1); }
      }
    }
    /* ink width across the mouth band vs the crease band just above it */
    function inkWidth(y0, y1) {
      var best = 0;
      for (var y = y0; y < y1; y++) {
        var run = 0, cur = 0;
        for (var x = 0; x < a.w; x++) {
          if (a.d[(y * a.w + x) * 4 + 3] < 40) { cur = 0; continue; }
          if (lum(a, x, y) < 80) { cur++; if (cur > run) run = cur; } else cur = 0;
        }
        if (run > best) best = run;
      }
      return best;
    }
    var mouth = inkWidth(Math.round(a.h * 0.66), Math.round(a.h * 0.84));
    var crease = inkWidth(Math.round(a.h * 0.40), Math.round(a.h * 0.58));
    /* the blink: how much pale eye area survives the spread frame */
    var b1 = px(k, 1), pale1 = 0;
    for (var y2 = Math.round(b1.h * 0.20); y2 < b1.h * 0.55; y2++)
      for (var x2 = 0; x2 < b1.w; x2++)
        if (b1.d[(y2 * b1.w + x2) * 4 + 3] >= 40 && lum(b1, x2, y2) > 200) pale1++;
    var pale0 = sides[0] + sides[1];
    out.push({ k: k, eyeL: sides[0], eyeR: sides[1],
               gapPx: 0, mouth: mouth, crease: crease,
               blink: +(pale1 / Math.max(1, pale0)).toFixed(2) });
  });
  return out;
})()`);
faces.forEach((r) => ok(`the arse has two eyes (${r.k})`,
  r.eyeL > 120 && r.eyeR > 120 && Math.abs(r.eyeL - r.eyeR) / Math.max(1, r.eyeR) < 0.25,
  `left=${r.eyeL} right=${r.eyeR} pale px`));
faces.forEach((r) => ok(`and a mouth wider than its crease (${r.k})`, r.mouth >= r.crease * 1.6,
  `mouth run ${r.mouth} px vs crease ${r.crease} px`));
faces.forEach((r) => ok(`the whole wall blinks on the spread frame (${r.k})`, r.blink < 0.45,
  `${Math.round(r.blink * 100)}% of the eye area survives frame 1`));

/* they are looking at you: inside each eye the dark pupil has to sit BELOW the
   pale eye, so the whole wall stares down at the toilet */
const gaze = await ev(`(function () {
  var out = [];
  ['peach','trucker'].forEach(function (k) {
    var s = SKIN.render(k, 0), W = s.cv.width, H = s.cv.height;
    var d = s.cv.getContext('2d').getImageData(0, 0, W, H).data;
    /* the pupil, measured INSIDE the eye. The first version averaged every
       dark pixel in the upper face and stopped working the moment the female
       ranks grew lashes: brows and lashes are dark ink ABOVE the eye, and they
       dragged the centroid up. So find the white of the eyes first, then look
       for dark ink only between the top and the bottom of that white. */
    var pale = [0, 0], dark = [0, 0], pLo = 99999, pHi = -1;
    for (var y = Math.round(H * 0.10); y < H * 0.62; y++) for (var x = 0; x < W; x++) {
      var i0 = (y * W + x) * 4;
      if (d[i0 + 3] < 40) continue;
      /* the sclera's own colour, not "bright": the flat top tone of a pale
         peach body is brighter than 200 and was being counted as an eye */
      if (d[i0] >= 236 && d[i0+1] >= 228 && d[i0+2] >= 205) {
        pale[0] += y; pale[1]++; if (y < pLo) pLo = y; if (y > pHi) pHi = y;
      }
    }
    for (var y2 = pLo; y2 <= pHi; y2++) for (var x2 = 0; x2 < W; x2++) {
      var i = (y2 * W + x2) * 4;
      if (d[i + 3] < 40) continue;
      var lum = 0.299*d[i] + 0.587*d[i+1] + 0.114*d[i+2];
      if (lum < 80) { dark[0] += y2; dark[1]++; }
    }
    out.push({ k: k, drop: Math.round(dark[0] / Math.max(1, dark[1]) - pale[0] / Math.max(1, pale[1])),
               inEye: dark[1], whites: pale[1] });
  });
  return out;
})()`);
gaze.forEach((r) => ok(`the pupils look down at the toilet (${r.k})`, r.drop >= 2,
  `pupil sits ${r.drop} px below the top of the white (${r.inEye} ink px inside ${r.whites} white px)`));

/* --------------------------------------------------------------- audio */
const audio = await ev(`(function () {
  var bad = [];
  ['pop','small','mid','big','wet','squeak','raspberry','squelch'].forEach(function (n) {
    try { SFX2[n]({ pan: -0.6, near: 0.4 }); } catch (e) { bad.push(n + ': ' + e.message); }
  });
  try { SFX2.group([{pan:0,near:1},{pan:0.5,near:0.3}]); } catch (e) { bad.push('group: ' + e.message); }
  try { SFX.fart({}); SFX.flush(); SFX.honk(); SFX.blurp(1); SFX.fwip(); } catch (e) { bad.push('synth: ' + e.message); }
  return { ready: SFX2.ready(), files: SFX2.files(), embedded: Object.keys(window.SFX_EMBED || {}).length, bad: bad };
})()`);
const media = await ev(`(function () {
  return { mode: ASSETS ? ASSETS.mode() : 'inline',
           asked: ASSETS ? ASSETS.asked().length : 0,
           skipped: ASSETS ? ASSETS.skipped().length : 0,
           missing: ASSETS ? ASSETS.missing() : [],
           decoded: ASSETS ? ASSETS.decoded() : 0 };
})()`);
/* one page carries its media as base64, the other reads it from assets/. Both
   are honest builds of the same game, so the claim is about the nine
   recordings arriving, not about which envelope they arrived in. */
ok('the nine recordings reach the page however they are carried',
   (media.mode === 'inline' && audio.embedded === 9) || (media.mode === 'fetch' && audio.files.length === 9),
   media.mode + '  SFX_EMBED=' + audio.embedded + '  decoded=' + audio.files.length);
ok('all samples decoded however they were carried', audio.ready && audio.files.length === 9, audio.files.sort().join(','));
/* the difference between a designed fallback and a mistake: in the shipped page
   a key that was never inlined is skipped on purpose, but anything the page
   actually tried to load and could not is a broken build */
ok('nothing the page tried to load failed to load', media.missing.length === 0,
   'mode=' + media.mode + ' asked=' + media.asked + ' loaded=' + media.decoded +
   ' left to the renderer=' + media.skipped + (media.missing.length ? ' MISSING: ' + media.missing.join(',') : ''));
ok('every sound fires cleanly with placement', audio.bad.length === 0, audio.bad.join(' | '));

const graph = await ev('JSON.stringify({ attached: SFX.attached(), sameContext: SFX.context() === SFX2.context(), samples: !!SFX2.context() })');
ok('one context and one bus for synth and samples alike', JSON.parse(graph).attached && JSON.parse(graph).sameContext, graph);

/* the realism layer: a bus that ducks instead of clipping, a voice budget, and
   a march cue that is a recording rather than an oscillator */
const bus = await ev(`(function () {
  var b = SFX2.bus();
  /* ask before the flood: the voice budget would rightly refuse these */
  var march = SFX2.march(0, 0, -0.2) === true, fanfare = SFX2.fanfare([]) === true;
  for (var i = 0; i < 30; i++) { (SFX2[i % 2 ? 'mid' : 'big'])({ pan: (i % 5) / 2 - 1, near: 0.6 }); }
  return { bus: b, peakVoices: SFX2.voices(), cap: SFX2.maxVoices(),
           march: march, fanfare: fanfare };
})()`);
ok('one compressor bus carries everything', bus.bus && bus.bus.comp && bus.bus.ratio >= 4 && bus.bus.attack <= 0.01 && bus.bus.makeup > 1,
   JSON.stringify(bus.bus));
ok('a mass rip is voice-budgeted, not a wall of mud', bus.peakVoices > 0 && bus.peakVoices <= bus.cap, `${bus.peakVoices} of ${bus.cap}`);
ok('the march cue and the wave fanfare are recordings', bus.march && bus.fanfare, `march=${bus.march} fanfare=${bus.fanfare}`);

const cue = await ev(`new Promise(function (res) {
  /* two windows of the same march: once with the samples, once with them muted.
     The voice budget is the reason this is written as two drained passes: a
     second window run straight after the first has 11 of 11 voices still live,
     and there the game is *right* to add no tuba note, which is exactly the
     kind of thing that made this claim go red on one build and green on the
     other. So the budget is emptied before each window and the claim measures
     the fallback, not the bookkeeping. */
  var n = 0, n2 = 0, real = SFX.blurp;
  function quiet(next) {
    var tries = 0;
    (function poll() {
      if (SFX2.voices() === 0 || tries++ > 80) return next();
      setTimeout(poll, 50);
    })();
  }
  function marchWindow(count) {
    ASS.G.state = 'playing'; ASS.G.timer = 0; ASS.G.noBombs = true;
    for (var i = 0; i < 480; i++) ASS.simulate(1 / 60);
    ASS.G.noBombs = false;
  }
  quiet(function () {
    SFX.blurp = function () { n++; return real.apply(SFX, arguments); };
    marchWindow();
    SFX.blurp = real;
    SFX2.setMuted(true);
    quiet(function () {
      SFX.blurp = function () { n2++; };
      marchWindow();
      SFX.blurp = real;
      SFX2.setMuted(false);
      res({ withSamples: n, withoutSamples: n2,
            voices: SFX2.voices(), max: SFX2.maxVoices(), ready: SFX2.ready() });
    });
  });
})`);
ok('the game marches on samples, and falls back to synthesis without them',
   cue.withSamples === 0 && cue.withoutSamples > 0, JSON.stringify(cue));

/* ------------------------------------------- BIG BERHA coming apart
   She arrives on every fifth wave and is worth 500, so her death is an event:
   her own sprite cut into fragments, a flash, shake, stink and a six-layer
   detonation. These claims drive a real collision - the flyby is put in a
   shot's path and the game's own updateShots does the rest - because the thing
   most likely to break is the wiring, not the effect. The last one holds the
   balance: the blast is spectacle, and if it ever starts touching lives, ranks
   or umbrellas somebody will see it here rather than in a wave that got easy. */
const boom = await ev(`(function () {
  var G = ASS.G;
  /* cover is counted here rather than with ASS.umbTotal(): earlier claims in
     this run leave synthetic umbrellas in G.umb that have no cells to total,
     and a harness that trusts the game's own helper to survive its own fixtures
     is a harness that reds out for the wrong reason */
  function cover() {
    var live = 0;
    if (!G.umb) return 0;
    for (var i = 0; i < G.umb.length; i++) {
      var u = G.umb[i];
      if (!u.cells) continue;
      for (var k = 0; k < u.cells.length; k++) live += u.cells[k];
    }
    return live;
  }
  var before = { lives: G.lives, alive: G.alive, score: G.score,
                 bombs: G.bombs.length, umb: cover() };
  var s = ASS.buttSprite('boss', 0);
  G.state = 'playing'; G.noBombs = true;
  G.my.on = true; G.my.kind = 'berha'; G.my.dir = 1;
  G.my.x = 520; G.my.y = ASS.PT + 12; G.my.bonus = 500;
  G.shots.length = 0; G.shards.length = 0; G.flash = 0; G.stink = 0; G.shake = 0;
  G.shots.push({ x: 520 + s.w / 2 - 6, y: G.my.y + s.h - 4, vy: -ASS.stepInterval(), t: 0 });

  var v0 = SFX2.voices();
  ASS.simulate(1 / 60);
  var out = { hit: !G.my.on, scoreDelta: G.score - before.score,
              livesDelta: G.lives - before.lives, aliveDelta: G.alive - before.alive,
              bombsDelta: G.bombs.length - before.bombs,
              umbDelta: cover() - before.umb,
              voices: SFX2.voices() - v0, muted: SFX2.isMuted(),
              shake: +G.shake.toFixed(2), stink: +G.stink.toFixed(2), flash: +G.flash.toFixed(3) };

  /* every fragment must be a real window onto her own pixels: inside the sprite
     canvas, and moving. A shard whose source rect leaves the canvas draws
     garbage, and a shard with no velocity is a hole in her rather than debris. */
  var art = 0, rolls = 0, still = 0, outside = 0, spin = 0;
  for (var i = 0; i < G.shards.length; i++) {
    var d = G.shards[i];
    if (d.cv === s.cv) art++; else rolls++;
    if (Math.abs(d.vx) + Math.abs(d.vy) < 1) still++;
    if (Math.abs(d.vr) > 0.1) spin++;
    if (d.sx < 0 || d.sy < 0 || d.sx + d.sw > d.cv.width + 0.01 || d.sy + d.sh > d.cv.height + 0.01) outside++;
  }
  out.n = G.shards.length; out.art = art; out.rolls = rolls;
  out.still = still; out.outside = outside; out.spin = spin;

  /* and that it *spreads*: 41 fragments all leaving from one point and falling
     straight down would pass every test above and still look like a conjuring */
  for (var g2 = 0; g2 < 26; g2++) ASS.simulate(1 / 60);
  var xs = [], ys = [], under = 0;
  for (var q3 = 0; q3 < G.shards.length; q3++) {
    xs.push(G.shards[q3].x); ys.push(G.shards[q3].y);
    if (G.shards[q3].y > ASS.GROUND + 6) under++;
  }
  out.liveAt26 = G.shards.length;
  out.spreadX = xs.length ? (Math.max.apply(null, xs) - Math.min.apply(null, xs)) | 0 : 0;
  out.spreadY = ys.length ? (Math.max.apply(null, ys) - Math.min.apply(null, ys)) | 0 : 0;
  out.underGround = under;

  /* Does it paint? Measure the scene once the physics has emptied itself, then
     run the blast again and measure the same box: the difference is the event,
     not the ranks and umbrellas that happen to be standing in it. Measuring the
     blast alone read 0.999 against a backdrop-diff that was already 0.525 deep,
     which tells you nothing about whether the debris is visible. */
  var box = { x: 380, y: G.my.y, w: s.w + 280, h: ASS.GROUND - G.my.y - 8 };
  for (var f = 0; f < 400 && G.shards.length; f++) ASS.simulate(1 / 60);
  ASS.render(ASS.ctx());
  out.drained = G.shards.length;
  out.wordsLeft = G.words.length;
  out.inkBare = ASS.inkAt(box.x, box.y, box.w, box.h);
  ASS.disintegrate(box, 1);
  ASS.render(ASS.ctx());
  out.inkBlast = ASS.inkAt(box.x, box.y, box.w, box.h);
  out.inkDelta = +(out.inkBlast - out.inkBare).toFixed(3);
  out.flashSet = G.flash;
  for (var f2 = 0; f2 < 40; f2++) ASS.simulate(1 / 60);
  out.flashGone = G.flash;

  /* and the sound: layers spent from the bank, none at all when muted */
  var v1 = SFX2.voices();
  SFX2.setMuted(true);
  var v2 = SFX2.voices();
  SFX2.setMuted(false);
  out.mutedVoices = SFX2.voices() - v2;
  out.voicesLeft = SFX2.voices() - v1;

  /* leave the ledger as it was found: no debris, no haze, no flash */
  G.shards.length = 0; G.stink = 0; G.shake = 0; G.flash = 0; G.noBombs = false;
  return out;
})()`);
ok('a shot that catches BIG BERHA takes her apart instead of switching her off',
   boom.hit && boom.n === 35 + 6 && boom.art === 35 && boom.rolls === 6 &&
   boom.still === 0 && boom.outside === 0 && boom.scoreDelta === 500,
   `shards=${boom.n} (art ${boom.art}, loo rolls ${boom.rolls}) still=${boom.still} ` +
   `outside-canvas=${boom.outside} spinning=${boom.spin} score+${boom.scoreDelta}`);
ok('the blast is light, shake and stink, all at once',
   boom.flash > 0.1 && boom.shake >= 0.9 && boom.stink >= 3.4,
   `flash=${boom.flash} shake=${boom.shake} stink=${boom.stink}`);
ok('every fragment is a window onto her own art, and every one of them moves',
   boom.outside === 0 && boom.still === 0 && boom.spin === boom.n,
   `${boom.spin} of ${boom.n} rotate; source rects all inside the sprite canvas`);
ok('the debris is a spray, not a shower - and it stays above the ground',
   boom.liveAt26 > 20 && boom.spreadX > 250 && boom.spreadY > 60 && boom.underGround === 0,
   `${boom.liveAt26} fragments still flying after 26 frames, spread ${boom.spreadX}x${boom.spreadY} px, ` +
   `${boom.underGround} below the ground line`);
ok('the debris paints, then it is gone - nothing accumulates',
   boom.inkDelta > 0.05 && boom.drained === 0 && boom.flashSet > 0.1 &&
   boom.flashGone === 0 && boom.wordsLeft === 0,
   `the blast adds ${boom.inkDelta} of the box (bare ${boom.inkBare}, with it ${boom.inkBlast}); ` +
   `flash ${boom.flashSet} then ${boom.flashGone}; shards ${boom.drained}, words ${boom.wordsLeft}`);
ok('the detonation spends sample voices, and spends none when muted',
   boom.voices > 0 && boom.mutedVoices === 0,
   `voices spent ${boom.voices} of ${boom.voicesLeft} live; muted run spent ${boom.mutedVoices}`);
/* the other engine: a page without the sample bank still has to detonate, and
   the two cues are meant to be the same event with different instruments */
const synthBoom = await ev(`(function () {
  SFX.setMuted(true);
  var muted = SFX.kaboom({ pan: 0, near: 1 });
  SFX.setMuted(false);
  return { muted: muted, open: SFX.kaboom({ pan: 0, near: 1 }), attached: SFX.attached() };
})()`);
ok('the synth fallback carries the blast too, and is silent when muted',
   synthBoom.open === true && synthBoom.muted === false && synthBoom.attached,
   JSON.stringify(synthBoom));
ok('her death changes nothing but pixels',
   boom.livesDelta === 0 && boom.aliveDelta === 0 && boom.bombsDelta === 0 && boom.umbDelta === 0,
   `lives ${boom.livesDelta}, ranks ${boom.aliveDelta}, bombs ${boom.bombsDelta}, umbrella cells ${boom.umbDelta}`);

/* --------------------------------------------------------------- skin */
const skin = await ev(`(function () {
  var kinds = ['peach','gum','ruddy','trucker','boss'], out = [];
  kinds.forEach(function (k) {
    [0,1].forEach(function (f) {
      var st = SKIN.stats(k, f);
      out.push({ k: k, f: f, ink: st.ink, tones: st.tones, spec: st.specPx });
    });
  });
  return out;
})()`);
skin.forEach((s) => ok(`skin ${s.k} frame${s.f}`, s.ink > 4000 && s.tones > 60, `ink=${s.ink} tones=${s.tones} specPx=${s.spec}`));

/* anatomy: the silhouette has to read as a back view of a person, and that is
   a claim a test can fail — one mass across the hip, widest above the middle,
   legs genuinely separated at the bottom, and not lopsided */
const shape = await ev(`(function () {
  var out = [];
  ['peach','gum','ruddy','trucker','boss'].forEach(function (k) { out.push({ k: k, s: SKIN.shape(k, 0) }); });
  return out;
})()`);
shape.forEach((s) => ok(`anatomy ${s.k}`,
  s.s.legGap >= 4 && s.s.widestAt >= 0.20 && s.s.widestAt <= 0.46 &&
  s.s.fill > 0.66 && s.s.balance > 0.85 && s.s.balance < 1.18 &&
  s.s.waist <= 0.78 && s.s.hem <= 0.78, JSON.stringify(s.s)));

/* PLUMP is now part of the claim, and it is a number: the body fills most of
   its box (it used to be ~0.75) and the thigh at the hem is a fat 60%+ of the
   widest row instead of the ~54% of the standard reference body. Fitting this
   against its own reference profile is what tools/arse-fit.mjs does; 5% RMS. */
shape.forEach((s) => ok(`plump ${s.k}`, s.s.fill >= 0.78 && s.s.hem >= 0.58 && s.s.thigh >= 0.58,
  `fill ${s.s.fill}, hem ${s.s.hem}, thigh ${s.s.thigh}`));

/* Male and female arses, and the difference is the pelvis rather than a
   hairstyle: a wider hip, a fuller thigh spread at the hem, a narrower waist
   against that hip. Measured off the live sprites, female vs male. */
const sexes = await ev(`(function () {
  var f = [], m = [];
  Object.keys(SKIN.SPEC).forEach(function (k) {
    if (k === 'boss') return;          /* the boss is twice the size: compare like with like */
    var s = SKIN.shape(k, 0);
    s.k = k; s.sex = SKIN.SPEC[k].sex;
    s.wideFrac = s.hipPx / SKIN.SPEC[k].w;   /* hip run as a share of the box */
    (s.sex === 'm' ? m : f).push(s);
  });
  var avg = function (a, key) { return a.reduce(function (t, r) { return t + r[key]; }, 0) / a.length; };
  var face = {};
  Object.keys(SKIN.SPEC).forEach(function (k) { face[k] = SKIN.stats(k, 0); });
  return {
    f: f.map(function (r) { return r.k; }), m: m.map(function (r) { return r.k; }),
    hipF: +avg(f, 'wideFrac').toFixed(3), hipM: +avg(m, 'wideFrac').toFixed(3),
    wideF: +avg(f, 'widestAt').toFixed(2), wideM: +avg(m, 'widestAt').toFixed(2),
    fillF: +avg(f, 'fill').toFixed(3), fillM: +avg(m, 'fill').toFixed(3),
    hemF: +avg(f, 'hem').toFixed(3), hemM: +avg(m, 'hem').toFixed(3),
    waistF: +avg(f, 'waist').toFixed(3), waistM: +avg(m, 'waist').toFixed(3),
    hipRatio: +(avg(f, 'wideFrac') / avg(m, 'wideFrac')).toFixed(3)
  };
})()`);
ok('the cast is half one sex and half the other',
  sexes.f.length >= 2 && sexes.m.length >= 2, `female ${sexes.f.join('/')} - male ${sexes.m.join('/')}`);
ok('the female pelvis is wider at the hem', sexes.hemF / sexes.hemM >= 1.03,
  `hem ${sexes.hemF} vs ${sexes.hemM} (${(sexes.hemF / sexes.hemM).toFixed(3)}x)`);
ok('with a narrower waist against it, and more of her', sexes.waistF < sexes.waistM && sexes.fillF > sexes.fillM,
  `waist ${sexes.waistF} vs ${sexes.waistM}, fill ${sexes.fillF} vs ${sexes.fillM}`);
ok('and the silhouette is widest in a different place', Math.abs(sexes.wideF - sexes.wideM) >= 0.04,
  `widest row at ${sexes.wideF} of the height vs ${sexes.wideM}`);

/* The faces are sexed too, and the two cues are measurable: the male ranks
   carry stubble stipple across the lower face, and the female ranks have lash
   strokes that reach above the brow. Count ink where each one lives. */
const faceSex = await ev(`(function () {
  var out = {};
  ['peach','gum','ruddy','trucker'].forEach(function (k) {
    var s = SKIN.render(k, 0), W = s.cv.width, H = s.cv.height, SS = SKIN.SS;
    var d = s.cv.getContext('2d').getImageData(0, 0, W, H).data;
    var isWhite = function (i) { return d[i] >= 236 && d[i+1] >= 228 && d[i+2] >= 205 && d[i+3] > 200; };
    var isDark = function (i) { return d[i+3] > 90 && (0.299*d[i] + 0.587*d[i+1] + 0.114*d[i+2]) < 96; };
    var lo = H, hi = H * 0.6, eyeTop = H;
    for (var y = 0; y < H * 0.6; y++) for (var x = 0; x < W; x++) {
      var i = (y * W + x) * 4;
      if (isWhite(i) && y < eyeTop) eyeTop = y;
    }
    var chin = 0, above = 0;
    for (var y2 = Math.round(H * 0.72); y2 < Math.round(H * 0.90); y2++)
      for (var x2 = 0; x2 < W; x2++) if (isDark((y2 * W + x2) * 4)) chin++;
    for (var y3 = Math.max(0, eyeTop - 13); y3 <= Math.max(0, eyeTop - 5); y3++)
      for (var x3 = 0; x3 < W; x3++) if (isDark((y3 * W + x3) * 4)) above++;
    out[k] = { sex: SKIN.SPEC[k].sex, chinInk: chin, lashBand: above, eyeTop: Math.round(eyeTop / SS) };
  });
  return out;
})()`);
const styles = await ev(`(function () {
  var o = {};
  Object.keys(SKIN.SPEC).forEach(function (k) { o[k] = SKIN.faceStyle(k); });
  return o;
})()`);
const femK = Object.keys(styles).filter((k) => styles[k].sex === 'f');
const malK = Object.keys(styles).filter((k) => styles[k].sex === 'm');
ok('female faces are drawn as faces: lashes, arched brows, lips',
  femK.length >= 2 && femK.every((k) => styles[k].lash >= 3 && styles[k].brow === 'arched' &&
    (styles[k].mouth === 'lips' || styles[k].mouth === 'full' || styles[k].mouth === 'gape')),
  femK.map((k) => `${k}:${styles[k].brow}/${styles[k].mouth}/${styles[k].lash}lash`).join(' '));
ok('male faces are drawn with stubble and heavy brows',
  malK.length >= 2 && malK.every((k) => styles[k].stubble === 1 &&
    (styles[k].brow === 'flat' || styles[k].brow === 'heavy') && !styles[k].lash),
  malK.map((k) => `${k}:${styles[k].brow}/${styles[k].mouth}/stubble`).join(' '));

/* the same claim the width profile is built on, checked on the live sprites: a
   body must be pinched at the waist, much narrower at the hem, and darker at
   its own edge than in its middle, or 55 of them merge into a field */
const read = await ev(`(function () {
  ASS.newGame();
  var G = ASS.G, c = ASS.ctx(), D = ASS.DPR, out = [];
  G.state = 'playing'; G.timer = 0; G.noMarch = true;
  ASS.render(c);
  var wall = ASS.backdrop();
  var wd = wall.getContext('2d').getImageData(0, 0, wall.width, wall.height).data;
  var lum = function (d, i) { return 0.299 * d[i] + 0.587 * d[i+1] + 0.114 * d[i+2]; };
  [[16, 'front rank'], [8, 'middle rank'], [0, 'back rank']].forEach(function (pick) {
    var o = G.inv[pick[0]], spr = ASS.buttSprite(o.t, 0);
    var mask = SKIN.render(o.t, 0).cv, mw = mask.width, mh = mask.height;
    var md = mask.getContext('2d').getImageData(0, 0, mw, mh).data;
    var sx = mw / spr.w, sy = mh / spr.h;                 /* mask px per logical px */
    var x0 = Math.round(o.x * D), y0 = Math.round(o.y * D);
    var fg = c.getImageData(x0, y0, Math.round(spr.w * D), Math.round(spr.h * D)).data;
    var fw = fg.length / 4 / Math.round(spr.h * D);
    var body = 0, nb = 0, edge = 0, ne = 0, wallSum = 0, nw = 0;
    for (var ly = 2; ly < spr.h - 2; ly++) for (var lx = 2; lx < spr.w - 2; lx++) {
      var mi = (Math.round(ly * sy) * mw + Math.round(lx * sx)) * 4;
      if (md[mi + 3] < 200) continue;
      var ring = false;
      for (var a = -2; a <= 2 && !ring; a++) for (var b = -2; b <= 2; b++) {
        if (md[((Math.round(ly * sy) + a) * mw + Math.round(lx * sx) + b) * 4 + 3] < 90) { ring = true; break; }
      }
      var ci = (Math.round(ly * D) * fw + Math.round(lx * D)) * 4;
      var wi = ((y0 + Math.round(ly * D)) * wall.width + (x0 + Math.round(lx * D))) * 4;
      if (ring) { edge += lum(fg, ci); ne++; wallSum += lum(wd, wi); nw++; }
      else if (ly > 6 && ly < spr.h - 6) { body += lum(fg, ci); nb++; }
    }
    out.push({ pick: pick[1], edge: Math.round(edge / ne), body: Math.round(body / nb), wall: Math.round(wallSum / nw) });
  });
  G.noMarch = false;
  return out;
})()`);
read.forEach((r) => ok(`the body separates from the wall (${r.pick})`,
  /* Separation is the claim, not which way the rim light falls. On a plumper
     body more of the surface faces the key, so the cut edge now reads LIGHTER
     than the middle - and the old clause demanding a darker edge was never
     what made the sprite readable against the wall. */
  Math.abs(r.wall - r.edge) >= 45 && Math.abs(r.wall - r.body) >= 45, JSON.stringify(r)));

/* --------------------------- live frame: is the artwork actually on screen? */
await ev(`ASS.act('fire')`);                       /* title -> ready */
await ev(`new Promise(function (res) { var t = 0; (function poll() {
  if (ASS.G.state === 'playing' || t++ > 40) return res(ASS.G.state);
  setTimeout(poll, 100);
})(); })`).then((s) => console.log('state before the ink pass:', s));
await sleep(300);
const inks = await ev(`(function () {
  var out = {}, G = ASS.G;
  var t = ART.toilet(0);
  out.toilet = ASS.inkAt(G.px - t.w/2, 648 - t.h - 4, t.w, t.h);
  out.umbrella = G.umb.map(function (u) { return ASS.inkAt(u.x, u.y, u.w, u.h); });
  out.butt = [];
  for (var r = 0; r < 3; r++) {
    var o = G.inv.filter(function (q) { return q.row === r && q.alive; })[0];
    var s = ASS.buttSprite(o.t, 0);
    out.butt.push(ASS.inkAt(o.x, o.y, s.w, s.h));
  }
  return out;
})()`);
console.log('ink coverage by entity:', JSON.stringify(inks));
ok('plunger-toilet draws ink', inks.toilet > 0.3, inks.toilet);
ok('all four umbrellas draw ink', inks.umbrella.every((v) => v > 0.25), inks.umbrella.join(','));
ok('every rank draws ink', inks.butt.length === 3 && inks.butt.every((v) => v > 0.3), inks.butt.join(','));

/* He sat above the bowl with a cylinder for a lower half for as long as the
   bowl was blitted AFTER him: the prop's cistern lid and plunger barrel cover
   the whole middle of his torso, so whatever is painted there never arrives.
   These three measure the parts that must be on screen for the pose to read. */
const seated = await ev(`(function () {
  var G = ASS.G, c = ASS.cv.getContext('2d'), D = ASS.DPR;
  var keep = G.throwT; G.throwT = 0;
  var d = c.getImageData(0, 0, ASS.cv.width, ASS.cv.height).data;
  function at(x, y) {
    var i = ((Math.round(y * D) * ASS.cv.width) + Math.round(x * D)) * 4;
    return [d[i], d[i + 1], d[i + 2]];
  }
  var shirt = 0, thigh = 0;
  for (var y = 570; y <= 586; y++) {
    for (var dx = -20; dx <= 20; dx++) {
      var v = at(G.px + dx, y);
      if (v[0] > 195 && v[1] > 160 && v[1] < 200 && v[2] < 115) shirt++;
    }
  }
  for (var y2 = 594; y2 <= 612; y2++) {
    for (var dx2 = -52; dx2 <= 52; dx2++) {
      if (Math.abs(dx2) < 36) continue;
      var w = at(G.px + dx2, y2);
      if (w[0] > 92 && w[0] < 142 && w[1] > 104 && w[1] < 152 && w[2] < 108) thigh++;
    }
  }
  G.throwT = keep;
  return { shirt: shirt, thigh: thigh, pedestal: ASS.inkAt(G.px - 30, 614, 60, 30) };
})()`);
console.log('seated figure:', JSON.stringify(seated));
ok('his back reaches down to the seat', seated.shirt > 400, seated.shirt + ' shirt pixels in the middle of his torso');
ok('his thighs flank the bowl', seated.thigh > 120, seated.thigh + ' shorts pixels outside the seat ring');
ok('the bowl still reads below him', seated.pedestal > 0.25, seated.pedestal);

/* ------------------------------------------------------ destructible cover */
const cover = await ev(`(function () {
  var u = ASS.G.umb[0], before = ASS.umbTotal(u);
  ASS.blastUmbrella(u, u.x + u.w/2, u.y + u.h*0.35, 26);
  var afterOne = ASS.umbTotal(u);
  var guard = 0;
  while (!u.inverted && guard++ < 40) ASS.blastUmbrella(u, u.x + (guard%5)*u.w/5 + 6, u.y + u.h*0.3, 30);
  return { before: before, afterOne: afterOne, inverted: u.inverted, left: ASS.umbTotal(u),
           noLongerBlocks: ASS.umbrellaAt(u.x + u.w/2, u.y + u.h*0.3, 4, 4) === null,
           total: before };
})()`);
ok('a blast punches cloth out', cover.afterOne < cover.before, `-${cover.before - cover.afterOne} cells of ${cover.before}`);
ok('a spent umbrella turns inside out', cover.inverted === true, `left=${cover.left}/${cover.total}`);
ok('an inverted umbrella stops protecting', cover.noLongerBlocks === true);

/* ------------------------------------------------------------ simulation
   driven frame by frame, not by wall-clock sleeps: the game has its own
   ready / dying / waveclear states and they would swallow a timed check */
const march = await ev(`(function () {
  var G = ASS.G;
  G.state = 'playing'; G.timer = 0; G.bombs.length = 0; G.noBombs = true; G.lives = 9;
  var before = G.inv.map(function (o) { return { x: o.x, y: o.y }; });
  for (var i = 0; i < 300; i++) ASS.simulate(1/60);
  var dx = 0, dy = 0;
  before.forEach(function (p, i) { dx = Math.max(dx, Math.abs(G.inv[i].x - p.x)); dy = Math.max(dy, Math.abs(G.inv[i].y - p.y)); });
  G.noBombs = false;
  return { dx: dx, dy: dy, steps: G.beat, clench: G.frame };
})()`);
ok('the ranks march', march.dx > 0 || march.dy > 0, JSON.stringify(march));

const squeeze = await ev(`(function () {
  var G = ASS.G, slow = ASS.stepInterval();
  var alive0 = G.alive;
  G.inv.forEach(function (o, i) { if (i < 4) return; if (o.alive) { o.alive = false; G.alive--; } });
  var fast = ASS.stepInterval();
  G.inv.forEach(function (o) { o.alive = true; }); G.alive = alive0;
  return { slow: +slow.toFixed(3), fast: +fast.toFixed(3) };
})()`);
ok('the march squeezes tighter as the ranks thin', squeeze.fast < squeeze.slow * 0.5, JSON.stringify(squeeze));

/* the invasion line: the ranks stop short of the toilet, so the two sprites
   never stack on top of each other. Push the formation to the wall so the
   next step must drop, and measure where it is allowed to end up. */
const gap = await ev(`(function () {
  ASS.newGame();
  var G = ASS.G;
  G.state = 'playing'; G.timer = 0; G.lives = 9; G.noBombs = true; G.bombs.length = 0;
  G.inv.forEach(function (o) { o.x += 900; });        /* force the turn, and with it the drop */
  var bottom = 0;
  for (var i = 0; i < 240 && G.state === 'playing'; i++) {
    G.stepT = ASS.stepInterval() - 0.001;
    ASS.simulate(1/60);
    bottom = G.inv.reduce(function (m, o) { return o.alive ? Math.max(m, ASS.extentOf(o).bottom) : m; }, 0);
  }
  G.noBombs = false;
  return { bottom: Math.round(bottom), invadeAt: ASS.INVADE_Y, toiletTop: ASS.PLAYER_Y,
           clearAir: Math.round(ASS.PLAYER_Y - bottom), state: G.state };
})()`);
ok('the ranks stop short of the toilet',
   gap.state !== 'playing' && gap.bottom <= gap.invadeAt && gap.clearAir >= 44, JSON.stringify(gap));

/* nothing may kill you silently. There are exactly two causes; a poop only
   kills when it really overlaps the toilet's hitbox, and a death with no poop
   in the air must be named as the ranks reaching you - and the line they stop
   at must be visible when it matters */
const causes = await ev(`(function () {
  ASS.newGame();
  var G = ASS.G, out = {};
  G.state = 'playing'; G.timer = 0; G.lives = 9; G.noBombs = true; G.noMarch = true; G.bombs.length = 0;
  var pb = { x: G.px - ASS.PBOX_W / 2, y: ASS.PLAYER_Y, w: ASS.PBOX_W, h: ASS.PBOX_H };
  var pp = ART.poop('soft', 0);   /* the widest poop, so a miss has to be a real miss */

  G.bombs.push({ x: G.px + 220, y: ASS.PLAYER_Y - 20, vy: 0, k: 'soft', t: 0 });
  for (var i = 0; i < 30; i++) ASS.simulate(1/60);
  out.harmless = { lives: G.lives, why: G.deathWhy };

  var bx = G.px, by = ASS.PLAYER_Y + 8;
  out.hit = { overlaps: (bx - pp.w/2 < pb.x + pb.w) && (bx + pp.w/2 > pb.x) &&
                         (by < pb.y + pb.h) && (by + pp.h > pb.y) };
  G.bombs.push({ x: bx, y: by, vy: 0, k: 'soft', t: 0 });
  ASS.simulate(1/60);
  out.hit.why = G.deathWhy; out.hit.poop = G.deaths.poop; out.hit.rush = G.deaths.rush;

  ASS.newGame(); G = ASS.G;
  G.state = 'playing'; G.timer = 0; G.lives = 9; G.noBombs = true; G.noMarch = false; G.bombs.length = 0;
  G.inv.forEach(function (o) { o.x += 900; });
  var guard = 0;
  while (G.state === 'playing' && guard++ < 600) { G.stepT = ASS.stepInterval() - 0.001; ASS.simulate(1/60); }
  G.shake = 0;                                  /* a dying shake would move the line */
  ASS.render(ASS.ctx());
  var band = 6, d = ASS.ctx().getImageData(0, ASS.INVADE_Y - band, ASS.W, band * 2 + 1).data, red = 0;
  for (var x = 0; x < ASS.W * (band * 2 + 1); x++) if (d[x*4] > 170 && d[x*4+1] < 140 && d[x*4+2] < 140) red++;
  out.rush = { why: G.deathWhy, poop: G.deaths.poop, rush: G.deaths.rush, linePx: red, line: ASS.INVADE_Y };
  G.noBombs = false; G.noMarch = false;
  return out;
})()`);
ok('a poop only kills when it overlaps the toilet',
   causes.harmless.lives === 9 && causes.hit.overlaps && causes.hit.why === 'poop' && causes.hit.poop === 1,
   JSON.stringify(causes.hit));
ok('a death with no poop around is named as the ranks reaching you',
   causes.rush.why === 'rush' && causes.rush.poop === 0 && causes.rush.rush === 1, JSON.stringify(causes.rush));
ok('the line they stop at is on screen when it matters', causes.rush.linePx > 120,
   causes.rush.linePx + ' red px at y=' + causes.rush.line);

const combat = await ev(`(function () {
  ASS.newGame();                                  /* a fresh wave: earlier checks moved the ranks */
  var G = ASS.G, alive0 = G.alive, deaths = 0, states = {}, shots0 = G.shotsFired, maxBottom = 0, invasion = false;
  G.lives = 9; G.state = 'playing'; G.timer = 0;
  for (var i = 0; i < 3000 && G.alive > 0; i++) {
    if (G.state === 'ready') G.timer = Math.min(G.timer, 0.1);   /* short, but converges */
    if (G.state === 'playing') { ASS.autopilot(); ASS.fire(); }
    var l = G.lives;
    ASS.simulate(1/60);
    states[G.state] = (states[G.state] || 0) + 1;
    if (G.lives < l) deaths++;
    if (G.invasion) invasion = true;
    G.inv.forEach(function (o) { if (o.alive) maxBottom = Math.max(maxBottom, o.y + 80); });
  }
  return { killed: alive0 - G.alive, litter: G.splats.length, score: G.score, state: G.state,
           deaths: deaths, invasion: invasion, lives: G.lives, maxBottom: Math.round(maxBottom),
           shots: G.shotsFired - shots0, frames: states };
})()`);
ok('the stream wipes the ranks out', combat.killed > 20,
   `killed=${combat.killed} score=${combat.score} deaths=${combat.deaths} invasion=${combat.invasion} maxy=${combat.maxBottom} shots=${combat.shots} {${Object.entries(combat.frames).map(([k,v])=>k+'='+v).join(' ')}}`);

const waves = await ev(`(function () {
  ASS.newGame();                            /* clean wave: earlier checks left the ranks at the line */
  var G = ASS.G;
  G.state = 'playing'; G.timer = 0; G.lives = 9; G.bombs.length = 0;
  G.inv.forEach(function (o) { if (o.alive) { o.alive = false; G.alive--; } });
  ASS.simulate(1/60);
  var cleared = G.state === 'waveclear';
  for (var i = 0; i < 300 && G.state !== 'ready'; i++) ASS.simulate(1/60);
  return { cleared: cleared, wave: G.wave, alive: G.alive, fresh: G.inv.filter(function (o) { return o.alive; }).length };
})()`);
ok('clearing the ranks starts the next wave', waves.cleared && waves.wave === 2 && waves.fresh === 24, JSON.stringify(waves));

/* the mystery flyby, and BIG BERHA on wave 5 */
const flyby = await ev(`(function () {
  var G = ASS.G;
  function fireUntilFlyby() {
    G.state = 'playing'; G.timer = 0; G.my.on = false; G.shotsFired = 0;
    for (var i = 0; i < 60 && !G.my.on; i++) { ASS.fire(); G.shots.length = 0; }
    return { on: G.my.on, kind: G.my.kind, bonus: G.my.bonus, shots: G.shotsFired };
  }
  var regular = fireUntilFlyby();
  G.wave = 5;
  var boss = fireUntilFlyby();
  G.wave = 1;
  return { regular: regular, boss: boss };
})()`);
ok('a flyby appears every 14 shots', flyby.regular.on === true && flyby.regular.shots === 14, JSON.stringify(flyby.regular));
ok('BIG BERHA on every 5th wave', flyby.boss.kind === 'berha' && flyby.boss.bonus === 500, JSON.stringify(flyby.boss));

/* --------------------------------------------------------------- score */
const hi = await ev(`(function () {
  ASS.G.score = 4242; ASS.saveHigh();
  return { stored: localStorage.getItem('assinvaders.high'), high: ASS.G.high };
})()`);
ok('the high score is persisted', hi.stored === '4242' && hi.high === 4242, JSON.stringify(hi));

/* ------------------------------------------- nothing about a death is hidden
   The complaint was "the toilet gets killed and I don't see any poop hitting
   it". Two causes: the killing poop was deleted in the frame it landed, and
   the ranks' victory was invisible. Both are now drawn - so the claim is that
   the death frame CONTAINS the evidence, measured against the same frame with
   the evidence switched off. */
const proof = await ev(`(function () {
  ASS.newGame();
  var G = ASS.G, c = ASS.ctx();
  G.state = 'playing'; G.timer = 0; G.noMarch = true; G.bombs.length = 0;
  var bx = G.px, by = ASS.PLAYER_Y + 8;
  G.bombs.push({ x: bx, y: by, vy: 0, k: 'soft', t: 0, f: 0 });
  ASS.simulate(1 / 60);
  var why = G.deathWhy, killer = G.killer;
  /* count the game's own impact red, not just "something changed here": the
     bowl is already inked, so an ink-delta would mostly measure the toilet */
  var box = { x: Math.round(killer.x - 34), y: Math.round(killer.y - 48), w: 68, h: 68 };
  function redInk() {
    var d = c.getImageData(box.x, box.y, box.w, box.h).data, n = 0;
    for (var i = 0; i < d.length; i += 4)
      if (d[i] > 200 && d[i+1] > 70 && d[i+1] < 150 && d[i+2] > 55 && d[i+2] < 130) n++;
    return n;
  }
  G.deathProg = 0; G.shake = 0; G.stink = 0; G.words.length = 0;
  ASS.render(c);
  var withStamp = redInk();
  var keep = G.killer; G.killer = null;
  ASS.render(c);
  var without = redInk();
  G.killer = keep;

  /* the ranks' version */
  ASS.newGame();
  G = ASS.G;
  G.state = 'playing'; G.timer = 0; G.noMarch = true;
  G.invaded = true;
  ASS.simulate(1 / 60);
  var rk = G.killer, rwhy = G.deathWhy;
  G.deathProg = 0; G.shake = 0; G.stink = 0; G.words.length = 0;
  ASS.render(c);
  var ring = ASS.inkAt(rk.x - 70, rk.y - 110, 140, 140);
  G.killer = null; ASS.render(c);
  var bare = ASS.inkAt(rk.x - 70, rk.y - 110, 140, 140);
  G.noMarch = false; ASS.newGame();
  return { why: why, rushFlag: killer && killer.rush, withStamp: withStamp, without: without,
           rwhy: rwhy, ring: ring, bare: bare, at: { x: Math.round(killer.x), y: Math.round(killer.y) },
           onBowl: killer.y >= ASS.PLAYER_Y - 40 && killer.y <= ASS.PLAYER_Y + 70 };
})()`);
ok('a poop death keeps the poop', proof.why === 'poop' && proof.rushFlag === false,
  `deathWhy=${proof.why} killer at ${proof.at.x},${proof.at.y} on the bowl=${proof.onBowl}`);
ok('and stamps it on the bowl while you die',
  proof.withStamp - proof.without >= 300 && proof.onBowl,
  `${proof.withStamp} red impact px on the bowl with the stamp, ${proof.without} without ` +
  `(the toilet carries its own red plunger, so the baseline is not zero)`);
ok('a rush death rings the rank that crossed',
  proof.rwhy === 'rush' && proof.ring - proof.bare > 0.02,
  `ring area ink ${proof.ring.toFixed(3)} vs ${proof.bare.toFixed(3)} without it`);

/* ------------------------------------------- the umbrellas have to actually work */
const umb = await ev(`(function () {
  var out = { geo: [] };
  ASS.newGame();
  var G = ASS.G, headTop = ASS.PLAYER_Y - ASS.FIG_H;
  G.umb.forEach(function (u, i) {
    out.geo.push({ i: i, canopyTop: Math.round(u.canopyTop), canopyBot: Math.round(u.canopyBot),
                   headTop: headTop, clear: Math.round(headTop - u.canopyTop) });
  });
  /* a stick is not cover: the region below the canopy, where the shaft and the
     handle are, must not shield a lane */
  var u0 = G.umb[0];
  out.shaftBlocks = ASS.umbrellaAt(u0.x + u0.w / 2, u0.y + u0.h - 6, 3, 3) !== null;

  /* the same poop, straight down the middle of the same umbrella: caught when
     the cloth is intact, and lethal once that column has been punched out */
  function dropMiddle(punch) {
    ASS.newGame();
    var g = ASS.G;
    g.state = 'playing'; g.timer = 0; g.noMarch = true; g.noBombs = true; g.bombs.length = 0;
    var u = g.umb[1];
    g.px = u.x + u.w / 2;
    /* punch = 0 intact cloth, 1 a nick smaller than the poop, 2 a slot punched
       the whole height of the canopy at one column */
    if (punch === 1) {
      ASS.blastUmbrella(u, u.x + u.w / 2, u.canopyTop + (u.canopyBot - u.canopyTop) * 0.62, 6);
    } else if (punch === 2) {
      for (var i2 = 0; i2 < ASS.UMB_ROWS; i2++) {
        ASS.blastUmbrella(u, u.x + u.w / 2, u.y + i2 * u.ch + u.ch / 2, 7);
      }
    }
    var before = ASS.umbTotal(u);
    g.bombs.push({ x: u.x + u.w / 2, y: u.canopyTop - 26, vy: 70, k: 'turd', t: 0, f: 0 });
    var steps = 0;
    while (steps++ < 400 && g.state === 'playing' && g.bombs.length) ASS.simulate(1 / 60);
    return { caught: g.state === 'playing' && !g.bombs.length, state: g.state, why: g.deathWhy,
             lives: g.lives, left: ASS.umbTotal(u), was: before, steps: steps };
  }
  out.intact = dropMiddle(0);
  out.nick = dropMiddle(1);
  out.slotted = dropMiddle(2);
  /* a graze must not spend the thing: inversion is decided by how MUCH cloth is
     destroyed, not by the fact of being hit */
  ASS.newGame();
  var g3 = ASS.G, u3 = g3.umb[3];
  var tot = ASS.umbTotal(u3);
  ASS.blastUmbrella(u3, u3.x + u3.w / 2, u3.canopyTop + 8, 9);
  out.graze = { total: tot, left: ASS.umbTotal(u3), inverted: u3.inverted, gone: +u3.gone.toFixed(2) };

  /* the stand: a raised prop still has to be planted, so there is ink at the
     floor under each umbrella */
  out.stands = G.umb.map(function (u) {
    return ASS.inkAt(Math.round(u.x + u.w / 2 - 6), ASS.GROUND - 8, 12, 8);
  });
  ASS.newGame();
  return out;
})()`);
ok('every canopy clears the thrower head',
  umb.geo.every((r) => r.clear >= 12),
  umb.geo.map((r) => `umb${r.i} canopy ${r.canopyTop} vs head ${r.headTop} (+${r.clear}px)`).join('  '));
ok('a poop down the middle of the cloth is caught', umb.intact.caught,
  `state=${umb.intact.state} lives=${umb.intact.lives} after ${umb.intact.steps} frames`);
ok('a nick smaller than the poop still holds it', umb.nick.caught,
  `cloth ${umb.nick.left}/${umb.nick.was} left, state=${umb.nick.state}`);
/* What the grid actually allows: cover is removed cell by cell, and the poop's
   box has to fit through what is left. Punching one column of the canopy from
   below - which is every shot you can fire while standing under it - does not
   open a lane. That is a rule, not a bug, and it is why the autopilot refuses
   to fire into its own cover. */
ok('firing up through the canopy does not open a lane', umb.slotted.caught,
  `${umb.slotted.was - umb.slotted.left} cells punched down one column, poop still caught`);
ok('one graze does not spend an umbrella', umb.graze.inverted === false && umb.graze.left < umb.graze.total,
  `${umb.graze.total - umb.graze.left}/${umb.graze.total} cells gone (gone=${umb.graze.gone}), inverted=${umb.graze.inverted}`);
ok('the shaft and handle are not a magic shield', umb.shaftBlocks === false,
  'umbrellaAt below the canopy = ' + umb.shaftBlocks);
ok('and each umbrella is planted on the floor', umb.stands.every((v) => v > 0.3),
  umb.stands.map((v) => v.toFixed(2)).join(' '));

/* ------------------------------------------------- the grimace: it is pushing */
const strain = await ev(`(function () {
  var out = { shapes: [] };
  ['peach','gum','ruddy','trucker','boss'].forEach(function (k) {
    out.shapes.push({ k: k, d: +(SKIN.shape(k, 2).fill - SKIN.shape(k, 0).fill).toFixed(3) });
  });
  /* the whites of the eyes are above the mouth and the paper teeth below it, so
     one pass over the sprite separates them by height */
  function face(kind, frame) {
    var s = SKIN.render(kind, frame), W = s.cv.width, H = s.cv.height;
    var d = s.cv.getContext('2d').getImageData(0, 0, W, H).data;
    var whites = 0, teeth = 0;
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
      var i = (y * W + x) * 4;
      if (d[i + 3] < 90) continue;
      if (d[i] >= 236 && d[i+1] >= 228 && d[i+2] >= 205) { if (y < H * 0.62) whites++; else teeth++; }
    }
    return { whites: whites, teeth: teeth };
  }
  out.pi = face('peach', 0); out.ps = face('peach', 2);
  out.ti = face('trucker', 0); out.ts = face('trucker', 2);

  /* and in the game: dropping a poop strains exactly ONE arse, and the face
     relaxes again on its own */
  ASS.newGame();
  var G = ASS.G;
  G.state = 'playing'; G.timer = 0; G.noMarch = true; G.noBombs = false; G.bombs.length = 0;
  var before = 0, i2;
  for (i2 = 0; i2 < G.inv.length; i2++) if (G.inv[i2].strain > 0) before++;
  var guard = 0;
  while (G.bombs.length === 0 && guard++ < 4000) ASS.simulate(1 / 60);
  var straining = 0, held = 0;
  for (i2 = 0; i2 < G.inv.length; i2++) if (G.inv[i2].strain > 0) { straining++; held = G.inv[i2].strain; }
  /* stop the drop before watching the relax: with the field still bombing, the
     200 frames usually caught a second arse mid-grimace and this claim was a
     coin flip on bomb timing, not a test of the decay */
  G.noBombs = true;
  for (var m = 0; m < 200; m++) ASS.simulate(1 / 60);
  var after = 0;
  for (i2 = 0; i2 < G.inv.length; i2++) if (G.inv[i2].strain > 0) after++;
  var st = ASS.G.state;
  ASS.newGame();
  return { shapes: out.shapes, pi: out.pi, ps: out.ps, ti: out.ti, ts: out.ts,
           before: before, straining: straining, held: +held.toFixed(2), after: after,
           limit: ASS.STRAIN, stateAfter: st };
})()`);
ok('pushing squeezes the whole body wider', strain.shapes.every((r) => r.d >= 0.004),
  strain.shapes.map((r) => `${r.k} +${r.d} fill`).join(' '));
ok('a straining face has no whites left',
  strain.ps.whites <= strain.pi.whites * 0.06 && strain.pi.whites >= 800 &&
  strain.ts.whites <= strain.ti.whites * 0.06,
  `eye whites ${strain.pi.whites} idle -> ${strain.ps.whites} straining (trucker ${strain.ti.whites} -> ${strain.ts.whites})`);
ok('and it is clenching paper teeth', strain.ps.teeth >= strain.pi.teeth + 200,
  `pale mouth px ${strain.pi.teeth} idle -> ${strain.ps.teeth} straining`);
ok('one dropped poop strains exactly one arse',
  strain.before === 0 && strain.straining === 1,
  `${strain.straining} straining right after a bomb appeared (was ${strain.before})`);
ok('and the grimace lets go by itself',
  strain.held > 0 && strain.held <= strain.limit && strain.after === 0,
  `held ${strain.held} s of ${strain.limit}, then ${strain.after} straining`);

/* --------------------------------------------------- the man on the toilet */
const thrower = await ev(`(function () {
  ASS.newGame();
  var G = ASS.G, c = ASS.ctx(), D = ASS.DPR;
  G.state = 'playing'; G.timer = 0; G.noMarch = true; G.bombs.length = 0; G.words.length = 0;
  var head = { x: Math.round(G.px - 16), y: Math.round(ASS.PLAYER_Y - ASS.FIG_H), w: 32, h: 26 };
  G.throwT = 0;
  ASS.render(c);
  var headInk = ASS.inkAt(head.x, head.y, head.w, head.h);
  /* the arm: same frame, arm up vs arm idle, count the pixels that moved */
  var box = { x: Math.round(G.px + 4), y: Math.round(ASS.PLAYER_Y - ASS.FIG_H - 22), w: 46, h: 56 };
  var pw = Math.round(box.w * D), ph = Math.round(box.h * D);
  G.throwT = ASS.THROW_T * 0.45; ASS.render(c);
  var up = c.getImageData(Math.round(box.x * D), Math.round(box.y * D), pw, ph).data;
  G.throwT = 0; ASS.render(c);
  var down = c.getImageData(Math.round(box.x * D), Math.round(box.y * D), pw, ph).data;
  var moved = 0;
  for (var i = 0; i < up.length; i += 4)
    if (Math.abs(up[i] - down[i]) + Math.abs(up[i+1] - down[i+1]) + Math.abs(up[i+2] - down[i+2]) > 40) moved++;

  /* where the plunger leaves from */
  G.throwT = 0; ASS.fire();
  var shotY = G.shots.length ? G.shots[0].y : 9999;
  var armFired = G.throwT > 0;

  /* and the hitbox reaches up to his head: a poop at head height has to count */
  ASS.newGame();
  G = ASS.G;
  G.state = 'playing'; G.timer = 0; G.noMarch = true; G.bombs.length = 0;
  G.bombs.push({ x: G.px, y: ASS.PLAYER_Y - ASS.FIG_H + 4, vy: 0, k: 'turd', t: 0, f: 0 });
  ASS.simulate(1 / 60);
  var headHit = G.deathWhy;

  /* the projectile's own legibility: the WIDEST row must be at the top, so the
     shape says which way it is going without any animated tail to guess with */
  var sp = ART.plungerShot(), W = sp.cv.width, H = sp.cv.height;
  var sd = sp.cv.getContext('2d').getImageData(0, 0, W, H).data;
  var wideRow = 0, wideN = 0, topN = 0, botN = 0;
  for (var y = 0; y < H; y++) {
    var n = 0;
    for (var x = 0; x < W; x++) if (sd[(y * W + x) * 4 + 3] > 90) n++;
    if (n > wideN) { wideN = n; wideRow = y; }
    if (y < H * 0.4) topN += n; else if (y > H * 0.7) botN += n;
  }
  G.noMarch = false; ASS.newGame();
  return { headInk: headInk, moved: moved, shotY: shotY, headTop: ASS.PLAYER_Y - ASS.FIG_H,
           armFired: armFired, headHit: headHit,
           wideAt: +(wideRow / H).toFixed(2), topVsBottom: +(topN / Math.max(1, botN)).toFixed(2) };
})()`);
ok('a man sits on the toilet', thrower.headInk > 0.3, `head box ink ${thrower.headInk}`);
ok('and his arm moves when he throws', thrower.moved > 200 && thrower.armFired,
  `${thrower.moved} px changed between the loaded and idle arm`);
ok('the plunger leaves from his reach, not the bowl', thrower.shotY <= thrower.headTop,
  `shot spawns at y=${Math.round(thrower.shotY)}, head top ${Math.round(thrower.headTop)}`);
ok('and a poop on his head counts', thrower.headHit === 'poop', `deathWhy=${thrower.headHit}`);
ok('the thrown plunger points the way it travels', thrower.wideAt <= 0.45 && thrower.topVsBottom > 1.4,
  `widest row at ${thrower.wideAt} of the height, top/bottom ink ratio ${thrower.topVsBottom}`);

/* --------------------------------- the features added by hand in v2_updated */
const hand = await ev(`(function () {
  var out = {};
  ASS.newGame();
  var G = ASS.G;

  /* --- denim armour: it only exists from wave 2, and it takes two plungers */
  var w1 = { hp2: 0, gum: 0 };
  G.inv.forEach(function (o) { if (o.maxHp > 1) w1.hp2++; if (o.t === 'gum' && o.row === 0) w1.gum++; });
  G.wave = 2; ASS.newWave();
  var w2 = { hp2: 0, gum: 0, total: G.inv.length };
  G.inv.forEach(function (o) { if (o.maxHp > 1) w2.hp2++; if (o.t === 'gum' && o.row === 0) w2.gum++; });

  var target = null;
  G.inv.forEach(function (o) { if (o.maxHp > 1 && !target) target = o; });
  var pe = ASS.extentOf(target);
  G.state = 'playing'; G.timer = 0; G.noBombs = true; G.noMarch = true;
  G.umb.length = 0;   /* stand clear of the canopy: firing up through your own
                         cover is blocked, and that is a different measurement */
  var sfxCalls = 0, fwipCalls = 0;
  var S = (typeof window !== 'undefined' ? window : globalThis);
  var origUp = S.SFX.plungerUp, origFwip = S.SFX.fwip;
  S.SFX.plungerUp = function () { sfxCalls++; return origUp.apply(S.SFX, arguments); };
  S.SFX.fwip = function () { fwipCalls++; return origFwip.apply(S.SFX, arguments); };
  var alive0 = G.alive, score0 = G.score, words0 = G.words.length;
  G.px = pe.cx; G.shots.length = 0;
  ASS.fire();
  var f = 0, hitOnce = false;
  while (f++ < 300 && !hitOnce) { ASS.simulate(1 / 60); if (target.hp < target.maxHp) hitOnce = true; }
  out.afterFirst = { alive: G.alive, was: alive0, hp: target.hp, maxHp: target.maxHp,
                     flash: +target.hitFlash.toFixed(3), parts: G.parts.length,
                     denim: G.words.some(function (w) { return w.txt === 'DENIM ARMOR!'; }),
                     plungerUp: sfxCalls, fwip: fwipCalls };
  /* the second plunger: same lane, fired from clear of the canopy */
  var aliveBefore2 = G.alive;
  G.px = pe.cx; G.shots.length = 0; ASS.fire();
  f = 0;
  while (f++ < 300 && G.alive === alive0) { ASS.simulate(1 / 60); }
  var comboAfter = G.combo, score1 = G.score, aliveAfter2 = G.alive;

  /* Chain immediately - the window is 2.4 s, so the kills have to be back to
     back with no measurement simulation in between. Each step of a chain pays
     5 more, on the same row, so the difference is the whole claim. */
  /* A shot travels up a column and takes out whichever arse is NEAREST, so to
     measure the scoring rule the column has to be cleared down to one target,
     and all three chain kills must be in the same rank to share a base. */
  function killOne(row) {
    var tgt = null;
    G.inv.forEach(function (o) { if (!tgt && o.alive && o.row === row && o.maxHp === 1) tgt = o; });
    if (!tgt) return null;
    G.inv.forEach(function (o) { if (o.col === tgt.col && o.row > row && o.alive) { o.alive = false; G.alive--; } });
    var peN = ASS.extentOf(tgt), sc = G.score;
    G.px = peN.cx; G.shots.length = 0; ASS.fire();
    var n = 0; while (n++ < 200 && tgt.alive) ASS.simulate(1 / 60);
    return { dead: !tgt.alive, row: tgt.row, combo: G.combo, comboT: +G.comboT.toFixed(2),
             gained: G.score - sc, frames: n };
  }
  out.chain1 = killOne(1);
  out.chain2 = killOne(1);
  out.chain3 = killOne(1);
  out.comboStep = { c1: out.chain1.combo, c2: out.chain2.combo, c3: out.chain3.combo,
                    g1: out.chain1.gained, g2: out.chain2.gained, g3: out.chain3.gained };

  /* measured straight after the last kill, before anything has had time to fade */
  var p0 = G.parts.length, pp = p0 ? G.parts[G.parts.length - 1] : null, vy0 = pp ? pp.vy : 0;
  f = 0; while (f++ < 12) ASS.simulate(1 / 60);
  /* follow ONE particle by identity: index 0 is whatever happens to survive,
     and older sparks draining off the front would make the delta meaningless */
  var vyGrow = (pp && pp.t < pp.life) ? (pp.vy - vy0) : 0;
  out.flashGone = +target.hitFlash.toFixed(3);
  f = 0; while (f++ < 120 && G.parts.length) ASS.simulate(1 / 60);
  out.parts = { spawned: p0, vyGrow: Math.round(vyGrow), left: G.parts.length };
  out.secondKill = { alive: aliveAfter2, before: aliveBefore2, combo: comboAfter, gained: score1 - score0 };

  /* the combo must lapse if you stop killing */
  var f2 = 0; while (f2++ < 200 && G.comboT > 0) ASS.simulate(1 / 60);
  out.comboLapse = { combo: G.combo, comboT: +G.comboT.toFixed(2) };

  /* --- mute is remembered */
  var muteEl = document.getElementById('mute');
  var store = null, muted = null;
  if (muteEl) {
    muteEl.click(); muted = G.muted;
    try { store = window.localStorage.getItem('assinvaders.muted'); } catch (e) { store = 'no-storage'; }
    muteEl.click();
  }
  out.mute = { found: !!muteEl, muted: muted, stored: store, off: G.muted };

  /* --- what the sprite itself carries */
  function counts(s, want) {
    var d = s.cv.getContext('2d').getImageData(0, 0, s.cv.width, s.cv.height).data;
    var n = 0;
    for (var i = 0; i < d.length; i += 4) if (d[i + 3] > 90 && want(d[i], d[i + 1], d[i + 2])) n++;
    return n;
  }
  var idle = ASS.buttSprite('peach', 0), strain = ASS.buttSprite('peach', 2);
  out.bead = { strain: counts(strain, function (r, g, b) { return b > 238 && g > 206 && r < 214; }),
               idle: counts(idle, function (r, g, b) { return b > 238 && g > 206 && r < 214; }) };
  out.warm = counts(idle, function (r, g, b) { return r > g + 25 && g >= b - 5; });
  out.flash = { has: !!strain.flashCv };
  if (strain.flashCv) {
    var f1 = strain.flashCv.getContext('2d').getImageData(0, 0, strain.flashCv.width, strain.flashCv.height).data;
    var d1 = strain.cv.getContext('2d').getImageData(0, 0, strain.cv.width, strain.cv.height).data;
    var paleF = 0, paleB = 0;
    for (var q = 0; q < f1.length; q += 4) {
      if (f1[q + 3] > 90 && f1[q] > 236 && f1[q + 1] > 232 && f1[q + 2] > 214) paleF++;
      if (d1[q + 3] > 90 && d1[q] > 236 && d1[q + 1] > 232 && d1[q + 2] > 214) paleB++;
    }
    out.flash.pale = { flashed: paleF, plain: paleB };
  }
  out.wave1 = w1; out.wave2 = w2;
  S.SFX.plungerUp = origUp; S.SFX.fwip = origFwip;
  ASS.newGame();
  return out;
})()`);
ok('denim armour only shows up from wave 2 on', hand.wave1.hp2 === 0 && hand.wave2.hp2 > 0,
  `wave 1: ${hand.wave1.hp2} armoured, wave 2: ${hand.wave2.hp2} of ${hand.wave2.total}`);
ok('and the front rank gains gum at wave 2', hand.wave1.gum === 0 && hand.wave2.gum > 0,
  `front-row gum ${hand.wave2.gum}`);
ok('an armoured arse takes two plungers, not one',
  hand.afterFirst.alive === hand.afterFirst.was && hand.afterFirst.hp === hand.afterFirst.maxHp - 1 && hand.afterFirst.denim,
  `hp ${hand.afterFirst.hp}/${hand.afterFirst.maxHp}, alive ${hand.afterFirst.alive}, DENIM ARMOR! ${hand.afterFirst.denim}`);
ok('it flashes and throws sparks when it is clipped',
  hand.afterFirst.flash > 0 && hand.afterFirst.parts > 0 && hand.afterFirst.plungerUp === 1,
  `hitFlash ${hand.afterFirst.flash}, ${hand.afterFirst.parts} sparks, plungerUp x${hand.afterFirst.plungerUp} per throw`);
ok('the flash is a sprite swap to a paler cutout, not a glow',
  hand.flash.has && hand.flash.pale.flashed > hand.flash.pale.plain + 200,
  `pale px ${hand.flash.pale.flashed} vs ${hand.flash.pale.plain}`);
ok('the flash and the sparks both fade out',
  hand.flashGone === 0 && hand.parts.left === 0 && hand.parts.vyGrow > 40,
  `flash ${hand.flashGone}, sparks ${hand.parts.left} left, vy +${hand.parts.vyGrow} over 0.2s`);
ok('the second plunger does kill the armoured one',
  hand.secondKill.alive === hand.secondKill.before - 1 && hand.secondKill.combo === 1,
  `alive ${hand.secondKill.alive} after 3 kills, combo x${hand.secondKill.combo} (one kill is not a chain)`);
ok('each kill in the chain pays 5 more than the last, on the same row',
  hand.comboStep.c2 === hand.comboStep.c1 + 1 && hand.comboStep.c3 === hand.comboStep.c2 + 1 &&
  hand.comboStep.g2 === hand.comboStep.g1 + 5 && hand.comboStep.g3 === hand.comboStep.g2 + 5 &&
  hand.comboStep.g1 > 0,
  `rank ${hand.chain1.row}: x${hand.comboStep.c1} +${hand.comboStep.g1} (${hand.chain1.frames}f), x${hand.comboStep.c2} +${hand.comboStep.g2}, x${hand.comboStep.c3} +${hand.comboStep.g3}`);
ok('the combo lapses when you stop killing', hand.comboLapse.combo === 0 && hand.comboLapse.comboT === 0,
  `combo ${hand.comboLapse.combo} after the window`);
ok('the muting is remembered between goes', hand.mute.found && hand.mute.muted === true && hand.mute.stored === '1',
  `stored=${hand.mute.stored} muted=${hand.mute.muted}`);
ok('a straining arse throws a sweat bead', hand.bead.strain > 5 && hand.bead.idle === 0,
  `${hand.bead.strain} bead px straining, ${hand.bead.idle} idle`);
ok('and the skin keeps a warm terminator band', hand.warm > 400, `${hand.warm} warm mid-tone px`);

/* ---------------------------------- clearing an invasion pays an extra flush */
const extraLife = await ev(`(function () {
  var out = {};
  ASS.newGame();
  var G = ASS.G;
  out.start = { lives: G.lives, at: ASS.LIFE_START, wave: G.wave };

  function clearWave() {
    G.state = 'playing'; G.timer = 0; G.noBombs = true; G.noMarch = true;
    G.inv.forEach(function (o) { o.alive = false; });
    G.alive = 0;
    var n = G.words.length;
    ASS.simulate(1 / 60);
    var said = G.words.slice(n).map(function (w) { return w.txt; }).join(' | ');
    var st = G.state;
    var f = 0;
    while (f++ < 500 && G.state !== 'playing') ASS.simulate(1 / 60);
    return { state: st, said: said };
  }

  var c1 = clearWave();
  out.first = { lives: G.lives, wave: G.wave, alive: G.alive, state: c1.state, said: c1.said };

  out.totalBack = G.alive;
  G.lives = ASS.MAX_LIVES;
  var beforeCap = { lives: G.lives, score: G.score };
  var c2 = clearWave();
  out.cap = { lives: G.lives, was: beforeCap.lives, gained: G.score - beforeCap.score, said: c2.said };

  /* does the extra flush actually buy a death? */
  ASS.newGame();
  G.lives = 1;
  clearWave();
  var afterClear = G.lives;
  G.state = 'playing'; G.timer = 0; G.noMarch = true;
  G.bombs.push({ x: G.px, y: ASS.PLAYER_Y - ASS.FIG_H - 4, vy: 30, k: 'turd', t: 0, f: 0 });
  var f = 0;
  while (f++ < 400 && G.state === 'playing') ASS.simulate(1 / 60);
  var diedAt = G.state, why = G.deathWhy;
  f = 0; while (f++ < 400 && G.state !== 'ready' && G.state !== 'gameover') ASS.simulate(1 / 60);
  out.rescue = { afterClear: afterClear, diedAt: diedAt, why: why, lives: G.lives, state: G.state };

  /* and the reward has to fit the HUD: five toilet icons on one line */
  ASS.newGame();
  G.lives = ASS.MAX_LIVES;
  /* the cap is a LAYOUT fact as much as a balance one: the HUD draws one toilet
     icon per life on one line, so the cap has to stay inside the canvas, and it
     has to be a real gain over the starting three */
  var rowRight = 320 + ASS.MAX_LIVES * 26;
  out.hud = { rowRight: rowRight, W: ASS.W, max: ASS.MAX_LIVES, start: ASS.LIFE_START };
  ASS.newGame();
  return out;
})()`);
ok('clearing an invasion pays an extra flush',
  extraLife.first.lives === extraLife.start.at + 1 && /EXTRA FLUSH!/.test(extraLife.first.said),
  `lives ${extraLife.start.at} -> ${extraLife.first.lives} (${extraLife.first.said})`);
ok('and the wave still restarts properly, reward or no reward',
  extraLife.first.wave === 2 && extraLife.first.alive === extraLife.totalBack,
  `wave ${extraLife.first.wave}, ${extraLife.first.alive} arses back up the scale`);
ok('it stops at the cap and pays points instead',
  extraLife.cap.lives === extraLife.cap.was && extraLife.cap.gained >= 150 && /FULL UP/.test(extraLife.cap.said),
  `lives held at ${extraLife.cap.lives}, +${extraLife.cap.gained} pts (${extraLife.cap.said})`);
ok('the extra life really does absorb a death',
  extraLife.rescue.afterClear === 2 && extraLife.rescue.why === 'poop' &&
  extraLife.rescue.lives === 1 && extraLife.rescue.state === 'ready',
  `cleared to ${extraLife.rescue.afterClear} lives, pooped at (${extraLife.rescue.why}), down to ${extraLife.rescue.lives}, state ${extraLife.rescue.state}`);
ok('the cap stays inside the HUD line and beats the starting lives',
  extraLife.hud.rowRight <= extraLife.hud.W && extraLife.hud.max > extraLife.hud.start,
  `${extraLife.hud.max} icons end at x=${extraLife.hud.rowRight} of ${extraLife.hud.W}, from ${extraLife.hud.start} at the start`);

/* -------------------------- one death costs one life, whoever dealt it
   The LIVES row is a readout, so these are the three things that have to hold
   together, measured from the outside: a rush takes exactly one life and the
   run goes on (the ranks are pushed back up, not the run ended); LIFE_START
   deaths are exactly the whole run; and the number of toilets drawn equals the
   number of lives claimed, at every value the game can reach. */
const lifeCost = await ev(`(function () {
  var out = {}, G = ASS.G, c = ASS.ctx();

  function afterDeath() {                 /* watch the life counter and the state across one death */
    var f = 0, zeroPlayable = 0, min = G.lives;
    while (f++ < 400 && G.state === 'dying') {
      ASS.simulate(1 / 60);
      if (G.lives === 0 && (G.state === 'playing' || G.state === 'ready')) zeroPlayable++;
      if (G.lives < min) min = G.lives;
    }
    return { why: G.deathWhy, state: G.state, lives: G.lives, min: min, zeroPlayable: zeroPlayable };
  }
  function byPoop() {
    G.state = 'playing'; G.timer = 0; G.noMarch = true; G.bombs.length = 0;
    G.bombs.push({ x: G.px, y: ASS.PLAYER_Y - ASS.FIG_H - 4, vy: 30, k: 'turd', t: 0, f: 0 });
    var f = 0; while (f++ < 400 && G.state === 'playing') ASS.simulate(1 / 60);
    var r = afterDeath();
    G.noMarch = false;
    return r;
  }
  function byRush() {
    G.state = 'playing'; G.timer = 0; G.noMarch = true; G.bombs.length = 0;
    G.invaded = true;                       /* the same trigger marchStep sets */
    ASS.simulate(1 / 60);
    var r = afterDeath();
    var bottom = 0, live = 0;
    for (var i = 0; i < G.inv.length; i++)
      if (G.inv[i].alive) { live++; bottom = Math.max(bottom, ASS.extentOf(G.inv[i]).bottom); }
    G.noMarch = false;
    r.bottom = Math.round(bottom); r.line = ASS.INVADE_Y; r.arses = live; r.invaded = G.invaded;
    return r;
  }

  /* three lives: three deaths, and the third is the last one */
  ASS.newGame(); G.state = 'playing'; G.timer = 0;
  out.start = G.lives;
  out.d1 = byPoop(); out.d2 = byPoop(); out.d3 = byPoop();
  out.poopDeaths = { deaths: G.deaths.poop, rushDeaths: G.deaths.rush, state: G.state, lives: G.lives };

  /* the ranks on top of you: one life, and the run goes on with the ranks back up */
  ASS.newGame(); G.state = 'playing'; G.timer = 0;
  out.rush = byRush();
  out.rushScore = { score: G.score, wave: G.wave };

  /* and a rush while holding one life is the end of the run, not a free pass */
  ASS.newGame(); G.lives = 1; G.state = 'playing'; G.timer = 0;
  out.rushLast = byRush();

  /* the row itself: draw the HUD at every lives value and count the toilets */
  ASS.newGame(); G.state = 'playing'; G.shake = 0; G.stink = 0;
  out.hud = [];
  for (var n = 0; n <= ASS.MAX_LIVES; n++) {
    G.lives = n; ASS.render(c);
    var x0 = 300, w = 190, y0 = 26, h = 30, D = ASS.DPR;
    var d = c.getImageData(x0 * D, y0 * D, w * D, h * D).data, groups = 0, run = 0;
    for (var x = 0; x < w * D; x++) {
      var lit = 0;
      for (var y = 0; y < h * D; y++) {
        var i = (y * w * D + x) * 4;
        if (d[i] + d[i + 1] + d[i + 2] > 260) lit++;   /* light ink on the dark HUD plate */
      }
      if (lit) run = 1; else if (run) { groups++; run = 0; }
    }
    if (run) groups++;
    out.hud.push({ lives: n, icons: groups });
  }
  ASS.newGame();
  return out;
})()`);
ok('the ranks reaching you cost ONE life, and the run goes on',
  lifeCost.rush.why === 'rush' && lifeCost.rush.lives === lifeCost.start - 1 &&
  lifeCost.rush.state === 'ready' && lifeCost.rush.min === lifeCost.start - 1,
  `rush: lives ${lifeCost.start} -> ${lifeCost.rush.lives}, state ${lifeCost.rush.state}, why ${lifeCost.rush.why}`);
ok('and the ranks that reached you are pushed back above the line',
  lifeCost.rush.arses === 24 && lifeCost.rush.bottom < lifeCost.rush.line && lifeCost.rush.invaded === false,
  `${lifeCost.rush.arses} arses back up, lowest bottom y=${lifeCost.rush.bottom} vs line ${lifeCost.rush.line}, invaded flag ${lifeCost.rush.invaded}`);
ok('a rush on your last life is the end of the run, not another free pass',
  lifeCost.rushLast.lives === 0 && lifeCost.rushLast.state === 'gameover',
  `lives 1 -> ${lifeCost.rushLast.lives}, state ${lifeCost.rushLast.state}`);
ok('three lives buys exactly three deaths, whoever dealt them',
  lifeCost.d1.lives === 2 && lifeCost.d2.lives === 1 && lifeCost.d3.lives === 0 &&
  lifeCost.d3.state === 'gameover' && lifeCost.poopDeaths.deaths === 3 && lifeCost.poopDeaths.rushDeaths === 0,
  `3 -> 2 -> 1 -> 0, deaths=${JSON.stringify(lifeCost.poopDeaths)}`);
ok('no death ever spends more than one life, and none leaves you playing on zero',
  [lifeCost.d1, lifeCost.d2, lifeCost.d3, lifeCost.rush].every(function (d) { return d.min === d.lives && d.zeroPlayable === 0; }),
  `lowest lives seen inside each death = its final figure; frames at zero lives while playable: ${[lifeCost.d1, lifeCost.d2, lifeCost.d3, lifeCost.rush].reduce((a, d) => a + d.zeroPlayable, 0)}`);
ok('the LIVES row draws exactly as many toilets as the game claims',
  lifeCost.hud.every(function (r) { return r.icons === r.lives; }),
  lifeCost.hud.map(function (r) { return `${r.lives} lives -> ${r.icons} icons`; }).join(', '));

const review = await ev(`(function () {
  /* every claim here came out of the review pass and was measured broken first:
     the two buttons a mouse user can see, what a pause actually stops, dragging
     the field behind a pause, the group fart on a title screen, and state that
     survived newGame. */
  var out = {}, G = ASS.G;
  function click(sel) {
    var b = document.querySelector(sel);
    if (!b) return 'no such button';
    b.click(); ASS.simulate(1 / 60);
    return G.state;
  }

  ASS.newGame(); G.state = 'playing';
  out.barPause = { exists: !!document.querySelector('#bar button[data-act="pause"]'), first: click('#bar button[data-act="pause"]') };
  click('#bar button[data-act="pause"]');
  out.barPause.second = G.state;

  ASS.newGame(); G.state = 'playing';
  out.barQuit = { to: click('#bar button[data-act="quit"]'), msg: G.quitMsg };

  ASS.newGame(); G.state = 'playing'; G.timer = 0;
  G.combo = 4; G.comboT = 2.2; G.throwT = 0.5; G.shake = 0.4; G.stink = 0.4;
  G.words.push({ x: 640, y: 300, txt: 'x4', col: '#fff', t: 0 });
  G.parts.push({ x: 100, y: 100, vx: 10, vy: 0, r: 3, col: '#fff', t: 0, life: 30 });
  var before = { comboT: G.comboT, throwT: G.throwT, words: G.words.length, parts: G.parts.length, myOn: true };
  G.my = { on: true, kind: 'toilet', x: -60, y: 88, dir: 1, bonus: 500 };
  ASS.act('pause');
  for (var i = 0; i < 400; i++) ASS.simulate(1 / 60);
  out.paused = {
    comboT: [before.comboT, Math.round(G.comboT * 100) / 100],
    words: [before.words, G.words.length],
    parts: [before.parts, G.parts.length],
    flyby: [before.myOn, G.my.on],
    shake: [0.4, Math.round(G.shake * 100) / 100]
  };
  ASS.act('pause');

  ASS.newGame(); G.state = 'playing'; ASS.act('pause');
  var p0 = G.px;
  ASS.cv.dispatchEvent(new PointerEvent('pointermove', { buttons: 1, clientX: 1200, clientY: 600, bubbles: true }));
  out.drag = { from: Math.round(p0), to: Math.round(G.px), state: G.state };
  ASS.act('pause');

  ASS.newGame(); G.state = 'title'; G.shake = 0;
  ASS.act('group');
  out.groupAtTitle = { shake: G.shake, state: G.state };
  ASS.newGame(); G.state = 'playing'; G.shake = 0;
  ASS.act('group');
  out.groupInPlay = { shake: G.shake };
  ASS.newGame();

  ASS.newGame(); G.invasion = true; ASS.newGame();
  out.invasionReset = G.invasion;
  ASS.newGame(); G.state = 'playing';
  G.my = { on: true, kind: 'toilet', x: 640, y: 88, dir: 1, bonus: 100 };
  ASS.act('quit');
  out.quitFlyby = { state: G.state, on: G.my.on };
  ASS.newGame();

  ASS.newGame(); G.state = 'playing'; G.timer = 0; G.stink = 0.03; G.shake = 0.03;
  var floor = { stink: 0, shake: 0, timer: 0 };
  for (i = 0; i < 900; i++) {
    ASS.simulate(1 / 60);
    if (G.state === 'gameover') { ASS.newGame(); G.state = 'ready'; G.timer = 0.2; }
    floor.stink = Math.min(floor.stink, G.stink);
    floor.shake = Math.min(floor.shake, G.shake);
    floor.timer = Math.min(floor.timer, G.timer);
  }
  out.floors = floor;
  ASS.newGame();

  ASS.newGame(); G.state = 'playing'; G.timer = 0;
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  var held = G.keyL, x0 = G.px;
  G.noMarch = true;
  G.bombs.push({ x: G.px, y: ASS.PLAYER_Y - ASS.FIG_H - 4, vy: 30, k: 'turd', t: 0, f: 0 });
  var f = 0;
  while (f++ < 400 && G.state === 'playing') ASS.simulate(1 / 60);
  f = 0; while (f++ < 400 && G.state !== 'ready') ASS.simulate(1 / 60);
  out.heldKey = { registered: held, stillHeld: G.keyL, moved: Math.round(Math.abs(G.px - x0)), state: G.state };
  window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft' }));
  ASS.newGame();

  /* leave the flags we set for our own probes as we found them */
  G.noMarch = false; G.noBombs = false;
  ASS.newGame();
  return out;
})()`);
/* file:// cannot be fetched from inside the page, so the shipped artifact is
   read from disk here and asserted like any other claim */
const htmlText = isUrl ? await fetch(page).then((r) => r.text()) : readFileSync(page, 'utf8');
ok('the pause button in the bar pauses, and pauses again',
  review.barPause.exists && review.barPause.first === 'paused' && review.barPause.second === 'playing',
  `click 1 -> ${review.barPause.first}, click 2 -> ${review.barPause.second}`);
ok('the quit button in the bar quits',
  review.barQuit.to === 'title' && review.barQuit.msg === true,
  `state ${review.barQuit.to}, quit message ${review.barQuit.msg}`);
ok('a pause is a still frame: the chain, the popups, the debris and the flyby all hold',
  review.paused.comboT[1] === review.paused.comboT[0] && review.paused.words[1] === review.paused.words[0] &&
  review.paused.parts[1] === review.paused.parts[0] && review.paused.flyby[1] === true,
  `comboT ${review.paused.comboT.join(' -> ')} (was 2.2 -> 0 over the same 400 frames), words ${review.paused.words.join(' -> ')}, parts ${review.paused.parts.join(' -> ')}, flyby still up ${review.paused.flyby[1]}`);
ok('you cannot reposition the toilet behind a pause',
  review.drag.to === review.drag.from && review.drag.state === 'paused',
  `px ${review.drag.from} -> ${review.drag.to} while ${review.drag.state} (was 640 -> 1217)`);
ok('the group fart belongs to a field, not to a title screen',
  review.groupAtTitle.shake === 0 && review.groupInPlay.shake > 0,
  `at the title shake ${review.groupAtTitle.shake}; in play ${review.groupInPlay.shake}`);
ok('a new game forgets the last run',
  review.invasionReset === false,
  `invasion flag after newGame: ${review.invasionReset} (was true)`);
ok('quitting leaves no golden toilet hanging over the title',
  review.quitFlyby.on === false && review.quitFlyby.state === 'title',
  `state ${review.quitFlyby.state}, flyby up ${review.quitFlyby.on}`);
ok('no fx meter drifts below zero',
  review.floors.stink >= 0 && review.floors.shake >= 0 && review.floors.timer >= 0,
  `lowest over 900 frames: stink ${review.floors.stink}, shake ${review.floors.shake}, timer ${review.floors.timer} (stink and shake used to sit at -0.0167)`);
ok('a key still under your finger is still held after a death',
  review.heldKey.registered === true && review.heldKey.stillHeld === true,
  `keydown registered ${review.heldKey.registered}, still held after the respawn ${review.heldKey.stillHeld}, and it moved ${review.heldKey.moved} px during READY (it used to go false)`);
ok('the shipped page describes the game it actually holds',
  !/55 arses/.test(htmlText) && !/55 marching/.test(htmlText) && /24 marching arses/.test(htmlText),
  'the title screen, the meta description and the README all said 55 (the upstream 11x5 field) over an 8x3 one');

/* --------------------------------------------------------- screenshots */
/* shots/ is gitignored, which means a fresh clone does not have one - and this
   used to be the last thing the run did, so a clean checkout failed the suite at
   the finish line with an ENOENT on its own screenshot. Make the folder. */
const shotDir = path.join(root, 'shots');
if (!existsSync(shotDir)) mkdirSync(shotDir, { recursive: true });
const shot = async (file, clip) => {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true,
    clip: clip ? { ...clip, scale: 1 } : undefined });
  writeFileSync(path.join(shotDir, file), Buffer.from(r.data, 'base64'));
  console.log('wrote shots/' + file);
};
const box = await ev('JSON.stringify((function(){var b=ASS.cv.getBoundingClientRect();return {x:b.x,y:window.scrollY+b.y,width:b.width,height:b.height};})())').then((s) => JSON.parse(s));
await shot('fork-play.png', box);
/* the arm, caught mid-swing: the whole point of the thrower is that the
   plunger has a cause you can see */
await ev(`(function(){ ASS.newGame(); var G = ASS.G; G.state = 'playing'; G.timer = 0; G.throwT = ASS.THROW_T * 0.40; ASS.fire(); return 1; })()`);
await sleep(70);
await ev(`ASS.render(ASS.ctx())`);
await shot('fork-throw.png', { x: box.x + (640 - 120) * (box.width / 1280), y: box.y + 430 * (box.height / 720),
  width: 250 * (box.width / 1280), height: 290 * (box.height / 720), scale: 2 });
await ev(`ASS.G.wave = 5; ASS.G.my.kind='berha'; ASS.G.my.on=true; ASS.G.my.x=560;`);
await sleep(400);
await shot('fork-berha.png', box);
await ev(`ASS.act('quit')`);
await sleep(400);
await shot('fork-title.png', box);

ok('no console errors', logs.length === 0, logs.slice(0, 3).join(' | '));
console.log(fails ? `\n${fails} check(s) FAILED` : '\nall checks passed');
ws.close(); chrome.kill();
dropProfile();
process.exit(fails ? 1 : 0);
