/* bake-sprites.mjs — the game's art as PNG files you can look at, edit, and
   ship: the 15 arses from src/skin.js, the props from src/art.js (the plunger
   shot, two toilet frames, the TP roll, three poop bombs, both umbrella states,
   four splats, the fly, three puffs), and the one backdrop master from
   src/game.js (painted at the 1280x720 design size; the game fits it to whatever
   window it gets, so a 2x screen is an upscale rather than a second file).

   skin.js and art.js are renderers, not pictures: bodies are height fields and
   props are paths and gradients. The PNGs in assets/sprites/ are the same
   pixels as ordinary files, and the game now prefers them: both modules check
   for the file first and draw only if it is not there. So the files are an
   input you can edit, and the code is the fallback that keeps the game whole if
   one goes missing.

   That trades one kind of honesty for another. Output can drift from its
   generator, so --check compares an unedited file pixel-for-pixel with a fresh
   render — the page boots with the loader switched off, so that render is the
   code and never a PNG of itself. But hand-drawn art has no generator to agree
   with, so the manifest records the bytes that were reviewed: change a file and
   --check stops you and says "look at it, then --accept". After that the fork
   suite is the referee — it asserts what the pixels do (flat tones, two eyes, a
   blink, the anatomy, the plunger's silhouette, which cells of an umbrella are
   cover), which is exactly what a hand edit has to keep.

     node tools/bake-sprites.mjs            write assets/sprites/ + manifest.json
     node tools/bake-sprites.mjs --check    the files match the manifest (and,
                                            for generated art, the shader)
     node tools/bake-sprites.mjs --accept   record the files as reviewed hand art
     node tools/bake-sprites.mjs <page> [--check|--accept]   against some other built file

   Only the bodies are stored. The hit flash is derived from the body at render
   time (drawImage + a source-atop wash, skin.js), so storing it would double
   the files for nothing.

   No dependencies: chromium does the rendering and the PNG encoding, the same
   way audit.mjs and fork-check.mjs drive it.
*/
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHECK = process.argv.includes('--check');
const ACCEPT = process.argv.includes('--accept');
const ARG = process.argv.slice(2).find((a) => !a.startsWith('--'));

const MANIFEST_README =
  'assets/sprites/*.png are game INPUTS, not throwaway output: the game draws these files when they ' +
  'are present and falls back to src/skin.js (sprites: the 15 arses) or src/art.js (props: the 20 ' +
  'plunger/toilet/tp/poop/umbrella/splat/fly/puff files) when they are not. sha256 and pixels record ' +
  'the bytes that were reviewed and accepted. A file whose bytes differ from its manifest entry is an ' +
  'unreviewed change, and --check fails on it: look at it, then run `node tools/bake-sprites.mjs ' +
  '--accept` to accept it as the art. hand:true means a human drew it, so --check stops comparing it ' +
  'to the code - the fork suite judges hand art by what the pixels still do (flat tones, anatomy, ' +
  'eyes, blink, flash, the plunger silhouette, which umbrella cells are cover), which is the same ' +
  'thing it judges generated art by. canvas/pad/ow are not decorative: a sprite\'s dimensions are its ' +
  'hitbox, and the umbrella cover map is sampled from this file\'s alpha.';
const HTML = path.resolve(ARG || path.join(ROOT, 'assinvaders.html'));
const PAGE = 'file://' + HTML;
const OUT = path.join(ROOT, 'assets', 'sprites');
const MANIFEST = path.join(OUT, 'manifest.json');

const chromeBin = process.env.CHROME ||
  ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome']
    .find((c) => existsSync(c));
if (!chromeBin) { console.error('no chromium found (set CHROME=/path)'); process.exit(2); }
if (!existsSync(HTML)) { console.error(HTML + ' is missing - run: node tools/bundle.py (python3)'); process.exit(2); }

const profile = mkdtempSync('/tmp/bake-profile-');
const PORT = 8400 + (process.pid % 500);
const chrome = spawn(chromeBin, ['--headless=new', '--no-sandbox', '--disable-gpu',
  `--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`, '--window-size=1400,820',
  'about:blank'], { stdio: ['ignore', 'pipe', 'pipe'] });
chrome.stderr.on('data', () => {});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, nextId = 1;
const pending = new Map();
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error(method + ' timed out')); } }, 30000).unref();
  });
}
/* the expression goes to the page EXACTLY as written (the fork-check.mjs
   convention). audit.mjs wraps its argument in a function body instead, which
   silently throws away the value of a bare IIFE - the convention here is the
   one that cannot fail quietly, so every expression below is an IIFE that
   returns what it means to return */
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('eval threw: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
};

/* every sprite the renderer can produce: the kinds in SPEC, in the order the
   game warms them, times the frames it knows (0 clenched, 1 spread, 2 straining) */
const keys = async () => ev(`(function () {
  var kinds = SKIN.skinKinds().sort(function (a, b) {
    return (SKIN.SPEC[a].w * SKIN.SPEC[a].h) - (SKIN.SPEC[b].w * SKIN.SPEC[b].h);
  });
  var out = [];
  for (var i = 0; i < kinds.length; i++)
    for (var f = 0; f < SKIN.FRAMES.length; f++) out.push([kinds[i], SKIN.FRAMES[f]]);
  return out;
})()`);

/* the props: the file name art.js asks for, and the call that draws it. Both
   directions are checked at run time - art.js is asked for its list, and this
   table has to match it exactly, so a prop added to the game without a recipe
   here (or a recipe for a prop the game stopped asking for) stops the tool
   instead of quietly shipping a file nobody draws. */
const PROPS = {
  'plungerShot-0': 'ART.plungerShot()',
  'toilet-0': 'ART.toilet(0)', 'toilet-1': 'ART.toilet(1)',
  'tp-0': 'ART.tp(0)', 'tp-1': 'ART.tp(1)', 'tp-2': 'ART.tp(2)',
  'poop-turd-0': "ART.poop('turd', 0)", 'poop-swirl-0': "ART.poop('swirl', 0)",
  'poop-soft-0': "ART.poop('soft', 0)",
  'umb-ok': "ART.umbrella('ok')", 'umb-insideout': "ART.umbrella('insideout')",
  'splat-0': 'ART.splat(0)', 'splat-1': 'ART.splat(1)', 'splat-2': 'ART.splat(2)', 'splat-3': 'ART.splat(3)',
  'fly-0': 'ART.fly(0)', 'fly-1': 'ART.fly(1)',
  'puff-0': 'ART.puff(0)', 'puff-1': 'ART.puff(1)', 'puff-2': 'ART.puff(2)',
};

/* one sprite, rendered now, as PNG bytes (and, for --check, its pixels).
   SKIN.shader is the height-field path: the files on disk are compared against
   what the code draws, never against whatever the loader already decoded. */
const renderSprite = (expr) => ev(`(function () {
  var s = (${expr});
  /* props and arses hand back a baked record; the backdrop hands back a bare
     canvas, which is the same pixels with less bookkeeping */
  if (!s.cv) s = { cv: s, w: s.width, h: s.height, pad: 0, ow: 0 };
  var W = s.cv.width, H = s.cv.height;
  var d = s.cv.getContext('2d').getImageData(0, 0, W, H).data;
  return { png: s.cv.toDataURL('image/png').split(',')[1],
           w: s.w, h: s.h, cw: W, ch: H, pad: s.pad, ow: s.ow,
           /* a checksum of the pixels, not of the PNG: the encoder is allowed to
              change, the drawing is not */
           pixels: (function () {
             var n = 0, s2 = 0;
             for (var i = 0; i < d.length; i += 4) { s2 = (s2 + d[i] * 3 + d[i+1] * 5 + d[i+2] * 7 + d[i+3]) % 2147483647; n++; }
             return n + ':' + s2;
           })() };
})()`);

/* compare a committed PNG against the fresh canvas, in the browser: decode the
   file, draw it 1:1, diff the pixels */
const compareToPng = (base64, expr) => ev(`(function () {
  return new Promise(function (done) {
    var s = (${expr});
    if (!s.cv) s = { cv: s };
    var W = s.cv.width, H = s.cv.height;
    var live = s.cv.getContext('2d').getImageData(0, 0, W, H).data;
    var img = new Image();
    img.onload = function () {
      if (img.width !== W || img.height !== H) { done({ size: img.width + 'x' + img.height + ' != ' + W + 'x' + H }); return; }
      var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      var c = cv.getContext('2d');
      c.drawImage(img, 0, 0);
      var got = c.getImageData(0, 0, W, H).data;
      var diff = 0, first = null, worst = 0;
      for (var i = 0; i < live.length; i += 4) {
        var e = Math.abs(live[i] - got[i]) + Math.abs(live[i+1] - got[i+1]) +
                Math.abs(live[i+2] - got[i+2]) + Math.abs(live[i+3] - got[i+3]);
        if (e) { diff++; if (!first) first = ((i / 4) % W) + ',' + Math.floor((i / 4) / W); if (e > worst) worst = e; }
      }
      done({ diff: diff, first: first, worst: worst, px: live.length / 4 });
    };
    img.onerror = function () { done({ decode: 'could not decode the committed png' }); };
    img.src = 'data:image/png;base64,' + ${JSON.stringify(base64)};
  });
})()`);

/* the pixels of a committed file, under the same checksum renderOne uses, so a
   manifest hash means "these pixels" whether they came from the shader or from
   someone's image editor */
const pixelsOfPng = (base64) => ev(`(function () {
  return new Promise(function (done) {
    var img = new Image();
    img.onload = function () {
      var cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
      var c = cv.getContext('2d'); c.drawImage(img, 0, 0);
      var d = c.getImageData(0, 0, cv.width, cv.height).data;
      var n = 0, s2 = 0;
      for (var i = 0; i < d.length; i += 4) { s2 = (s2 + d[i] * 3 + d[i+1] * 5 + d[i+2] * 7 + d[i+3]) % 2147483647; n++; }
      done({ pixels: n + ':' + s2, cw: cv.width, ch: cv.height });
    };
    img.onerror = function () { done({ decode: 'the file does not decode as a png' }); };
    img.src = 'data:image/png;base64,' + ${JSON.stringify(base64)};
  });
})()`);

try {
  let ok = false;
  for (let i = 0; i < 40 && !ok; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); ok = true; }
    } catch (e) { await sleep(250); }
  }
  if (!ws) throw new Error('no debuggable page');
  ws.onmessage = (m) => {
    const j = JSON.parse(m.data);
    if (j.method) return;
    const p = pending.get(j.id); if (!p) return;
    pending.delete(j.id);
    if (j.error) p.reject(new Error(j.error.message)); else p.resolve(j.result);
  };
  await new Promise((r) => ws.onopen = r);
  await send('Runtime.enable');
  await send('Page.enable');
  /* The tools have to see the drawing, not the files. With the loader switched
     off every sprite on this page comes out of the code, which is the only thing
     a generated file is allowed to be compared against - and the only way to
     write a PNG from code when a PNG of the same name already sits on disk. */
  await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.ASSETS_OFF = 1;' });
  await send('Page.navigate', { url: PAGE });
  for (let i = 0; i < 30; i++) {
    const ready = await ev('(function(){ return typeof SKIN + ":" + (SKIN && SKIN.skinKinds && SKIN.skinKinds().length); })()').catch(() => 'no');
    if (/^object:\d+$/.test(ready)) break;
    await sleep(400);
  }
  const ua = await ev('(function(){ return navigator.userAgent; })()');
  const arses = await keys();
  const wantProps = await ev('(function(){ return ART.propVariants(); })()');

  /* One list for everything the game asks for: the arses from skin.js and the
     props from art.js, each carrying the call that draws it procedurally. The
     two lists are cross-checked against the game itself in both directions, so
     a prop added to art.js without a recipe here stops the tool rather than
     shipping a file that nothing draws - or, worse, a file the game asks for and
     nobody wrote. */
  const units = [];
  for (const [kind, frame] of arses) {
    units.push({ family: 'sprites', stem: `${kind}-f${frame}`, file: `${kind}-f${frame}.png`,
                 expr: `SKIN.shader(${JSON.stringify(kind)}, ${frame})`, meta: { kind, frame } });
  }
  for (const name of wantProps) {
    if (!PROPS[name]) {
      console.error(`bake-sprites: art.js asks for prop-${name}.png and this tool has no recipe for it.`);
      console.error('            add it to PROPS, or the file and the code drift apart quietly.');
      process.exit(1);
    }
    units.push({ family: 'props', stem: name, file: `prop-${name}.png`, expr: PROPS[name], meta: { name } });
  }
  /* the sky: one design-size master, and the game fits it to whatever window it
     gets, so there is exactly one file and it is baked at the design size */
  units.push({ family: 'backgrounds', stem: 'backdrop', file: 'backdrop.png',
               expr: 'ASS.bakeBackdrop(1)', meta: { name: 'backdrop' } });
  for (const name of Object.keys(PROPS)) {
    if (!wantProps.includes(name)) {
      console.error(`bake-sprites: this tool knows prop-${name}.png but art.js no longer asks for it`);
      process.exit(1);
    }
  }
  const byStem = new Map(units.map((u) => [u.stem, u]));
  const stemOf = (file) => file.replace(/\.png$/, '').replace(/^prop-/, '');
  const pose = (e) => e.frame === undefined ? ''
    : e.frame === 0 ? 'clenched' : e.frame === 1 ? 'spread' : 'straining';
  const manifest = () => {
    if (!existsSync(MANIFEST)) { console.error('assets/sprites/manifest.json is missing - run: node tools/bake-sprites.mjs'); process.exit(1); }
    const man = JSON.parse(readFileSync(MANIFEST, 'utf8'));
    const rows = [];
    for (const family of ['sprites', 'props', 'backgrounds'])
      for (const e of (man[family] || [])) rows.push({ e, u: byStem.get(stemOf(e.file)) });
    return { man, rows };
  };

  if (!CHECK && !ACCEPT) {
    mkdirSync(OUT, { recursive: true });
    const rows = { sprites: [], props: [], backgrounds: [] };
    for (const u of units) {
      const r = await renderSprite(u.expr);
      const buf = Buffer.from(r.png, 'base64');
      writeFileSync(path.join(OUT, u.file), buf);
      rows[u.family].push(Object.assign({ file: u.file }, u.meta, {
        w: r.w, h: r.h, canvas: [r.cw, r.ch], pad: r.pad, ow: r.ow,
        bytes: buf.length, sha256: createHash('sha256').update(buf).digest('hex'),
        pixels: r.pixels, hand: false }));
      console.log(`  ${u.file.padEnd(22)} ${String(r.cw).padStart(4)}x${String(r.ch).padEnd(4)}  ` +
                  `${(buf.length / 1024).toFixed(1).padStart(6)} KB` + (r.ow ? `  outlined ${r.ow}px` : ''));
    }
    writeFileSync(MANIFEST, JSON.stringify({
      _readme: MANIFEST_README,
      generator: 'tools/bake-sprites.mjs', source: 'src/skin.js (the arses) + src/art.js (the props)',
      chromium: ua, sprites: rows.sprites, props: rows.props, backgrounds: rows.backgrounds,
    }, null, 2) + '\n');
    const every = rows.sprites.concat(rows.props, rows.backgrounds);
    console.log(`\nwrote ${rows.sprites.length} arses, ${rows.props.length} props and ` +
                `${rows.backgrounds.length} sky, ` +
                `${(every.reduce((n, r) => n + r.bytes, 0) / 1024).toFixed(1)} KB into assets/sprites/`);
    console.log('the hit flash is NOT stored: skin.js derives it from the body (drawImage + a source-atop wash)');
  } else if (ACCEPT) {
    /* record the files that are on disk as the reviewed art. This is the step a
       human takes after looking at their own edit; it does not touch the files,
       only what the manifest claims about them. */
    const { man, rows } = manifest();
    let bad = 0, acc = 0;
    for (const { e, u } of rows) {
      if (!u) { console.log(`FAIL  ${e.file}: nothing in the game asks for this file any more`); bad++; continue; }
      const file = path.join(OUT, e.file);
      if (!existsSync(file)) { console.log(`FAIL  ${e.file} is missing from disk`); bad++; continue; }
      const buf = readFileSync(file);
      const sha = createHash('sha256').update(buf).digest('hex');
      if (sha === e.sha256) {
        /* unchanged: it keeps its generated status, and with it the stronger
           promise that --check diffs it against the drawing every run */
        console.log(`same    ${e.file.padEnd(22)} unchanged since it was baked`);
        continue;
      }
      const px = await pixelsOfPng(buf.toString('base64'));
      if (px.decode) { console.log(`FAIL  ${e.file}: ${px.decode}`); bad++; continue; }
      if (px.cw !== e.canvas[0] || px.ch !== e.canvas[1]) {
        console.log(`FAIL  ${e.file} is ${px.cw}x${px.ch} but the game blits ${e.canvas[0]}x${e.canvas[1]}. ` +
                    'The loader would silently rescale it - paint at the canvas size, or scale the file down yourself.');
        bad++; continue;
      }
      const was = e.hand === true ? 'hand' : 'generated';
      e.sha256 = sha;
      e.pixels = px.pixels; e.bytes = buf.length; e.hand = true;
      console.log(`accept  ${e.file.padEnd(22)} ${String(px.cw)}x${String(px.ch).padEnd(4)}  ` +
                  `${(buf.length / 1024).toFixed(1).padStart(6)} KB  ${was} -> hand`);
      acc++;
    }
    if (bad) { console.log(`\n${bad} file(s) not accepted`); process.exitCode = 1; }
    else {
      man._readme = MANIFEST_README;
      writeFileSync(MANIFEST, JSON.stringify(man, null, 2) + '\n');
      console.log(`\n${acc} file(s) accepted as the art the game draws, ${rows.length - acc} still generated ` +
                  'from the code. The fork suite still has to pass.');
    }
  } else {
    const { man, rows } = manifest();
    let bad = 0, gen = 0, hand = 0;
    const seen = new Set();
    for (const { e, u } of rows) {
      if (!u) { console.log(`FAIL  ${e.file}: nothing in the game asks for this file any more`); bad++; continue; }
      seen.add(u.stem);
      const file = path.join(OUT, e.file);
      if (!existsSync(file)) { console.log(`FAIL  ${e.file} is missing from disk`); bad++; continue; }
      const buf = readFileSync(file);
      if (createHash('sha256').update(buf).digest('hex') !== e.sha256) {
        console.log(`FAIL  ${e.file}: bytes differ from the manifest, so this file has not been reviewed.\n` +
                    `      open it (or: node tools/png-map.mjs ${e.file}) and if it is the art you want:\n` +
                    `      node tools/bake-sprites.mjs --accept`); bad++; continue;
      }
      if (e.hand === true) {
        /* a human drew this one. The code is no longer its referee - the fork
           suite is, and it judges what the pixels do, not which pixels they are. */
        const cmp = await compareToPng(buf.toString('base64'), u.expr).catch((err) => ({ err: err.message }));
        if (cmp.err || cmp.decode) { console.log(`FAIL  ${e.file}: ${JSON.stringify(cmp)}`); bad++; continue; }
        hand++;
        console.log(`hand  ${e.file.padEnd(22)} by hand; ${cmp.diff || 0} px away from what the code would draw`);
        continue;
      }
      const r = await renderSprite(u.expr);
      if (r.pixels !== e.pixels) { console.log(`FAIL  ${e.file}: the code now draws different pixels (re-bake: node tools/bake-sprites.mjs)`); bad++; continue; }
      /* cheap gate passed: now the real one, pixel by pixel */
      const cmp = await compareToPng(buf.toString('base64'), u.expr).catch((err) => ({ err: err.message }));
      if (cmp.err || cmp.decode || cmp.size || cmp.diff) {
        console.log(`FAIL  ${e.file}: ${JSON.stringify(cmp)}`); bad++;
      } else {
        gen++;
        console.log(`ok    ${e.file.padEnd(22)} ${pose(e).padEnd(9)} ${cmp.px} px identical`);
      }
    }
    for (const u of units) {
      if (!seen.has(u.stem)) { console.log(`FAIL  ${u.file}: the game asks for this file and nothing on disk answers`); bad++; }
    }
    console.log(bad ? `\n${bad} file(s) out of step with the manifest`
                    : `\nclean  ${rows.length} art file(s): ${gen} match the code pixel for pixel, ${hand} are accepted hand art (judged by the fork suite)`);
    process.exitCode = bad ? 1 : 0;
  }
} catch (e) {
  console.error('bake failed: ' + e.message);
  process.exitCode = 1;
} finally {
  try { ws && ws.close(); } catch (e) {}
  chrome.kill('SIGKILL');
  /* SIGKILL is not a barrier: chromium is still flushing its profile while we
     get here, so a bare rmSync loses the race now and then and exits 1 after
     printing a perfectly clean verdict - which is the worst kind of failure, a
     green run that reports red. fork-check.mjs already retries its teardown; this
     now does the same, and a profile that survives is somebody's /tmp litter,
     not a broken build. */
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 120 }); } catch (e) {}
}
