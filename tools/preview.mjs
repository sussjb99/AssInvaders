#!/usr/bin/env node
/* Show a proposed art change before it is allowed to land.

   Every variant is a list of exact string edits applied to a private copy of
   `src/`; that copy is bundled to a temp page and screenshotted into `shots/`.
   The real `src/` and `assinvaders.html` are never touched, so a preview cannot
   put anything into the game by accident - and an edit that does not match
   exactly once in exactly one module refuses the variant rather than quietly
   showing you the current game.

     node tools/preview.mjs                 all variants
     node tools/preview.mjs hips-44 ...     just these

   The variants are listed below, each with what it changes and why.
*/
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = process.env.PAGE || path.join(ROOT, 'assinvaders.html');
const KIND = process.argv[2] || 'peach';
const PORT = 8185;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'arsefit-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(process.env.CHROMIUM || 'chromium', ['--headless=new', '--no-sandbox', '--disable-gpu',
  `--user-data-dir=${profile}`, '--window-size=900,700', `--remote-debugging-port=${PORT}`, 'about:blank'],
  { stdio: ['ignore', 'ignore', 'pipe'] });
chrome.stderr.on('data', () => {});

let url = null;
for (let i = 0; i < 100 && !url; i++) {
  try {
    const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    const p2 = l.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    if (p2) url = p2.webSocketDebuggerUrl;
  } catch (e) {}
  await sleep(150);
}
if (!url) { console.error('no debuggable page'); chrome.kill(); process.exit(1); }

const ws = new WebSocket(url);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('ws failed')); });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const q = pending.get(m.id); pending.delete(m.id); m.error ? q.rej(new Error(JSON.stringify(m.error))) : q.res(m.result); }
};
const send = (method, params) => new Promise((res, rej) => {
  const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params }));
});
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};

/* ------------------------------------------------------------- preview rig

   Render a PROPOSED change before it goes into the game. Each variant is a
   list of exact string edits against a private copy of src/; the copy is built
   to a temp HTML and screenshotted into shots/. `src/` and `assinvaders.html`
   are never touched, so nothing can land in the game by accident.

     node tools/preview.mjs                 all variants
     node tools/preview.mjs hips-44 ...     just these

   Every edit must match exactly once, or the variant is refused: a preview
   that silently applied nothing is worse than no preview.
*/
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';

const VARIANTS = [
  { name: 'current', note: 'what is in the game now (the control)', edits: [] },
  { name: 'hips-44', note: 'slighter seated man: hips 66 -> 58 px, thighs 104 -> 88 px',
    edits: [['var hipW = 33, waistW = 17, shW = 21;', 'var hipW = 29, waistW = 17, shW = 21;'],
            ['var thighW = 52;', 'var thighW = 44;']] },
  { name: 'shorts-brick', note: 'shorts in brick red instead of olive',
    edits: [["c.fillStyle = '#6e7a45'; c.fill();", "c.fillStyle = '#8c4a38'; c.fill();"]] },
  { name: 'shorts-grey', note: 'shorts in concrete grey: quieter against the bowl',
    edits: [["c.fillStyle = '#6e7a45'; c.fill();", "c.fillStyle = '#4a4f57'; c.fill();"]] },
  { name: 'sit-lower', note: 'sunk 6 px deeper into the bowl',
    edits: [['var waistY = shy + 24, hipY = seatTop + 19;', 'var waistY = shy + 24, hipY = seatTop + 25;'],
            ['var shy = seatTop - FIG_H + 20 - bob;', 'var shy = seatTop - FIG_H + 26 - bob;']] },
];
const wanted = process.argv.slice(2);
const variants = wanted.length ? VARIANTS.filter((v) => wanted.includes(v.name)) : VARIANTS;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'assinv-prev-'));
const built = [];

for (const v of variants) {
  const dir = path.join(tmp, v.name);
  cpSync(path.join(ROOT, 'src'), path.join(dir, 'src'), { recursive: true });
  for (const [from, to] of v.edits) {
    let touched = 0;
    for (const m of ['art.js', 'skin.js', 'sfx.js', 'sfx2.js', 'game.js']) {
      const f = path.join(dir, 'src', m);
      const t = fs.readFileSync(f, 'utf8');
      if (!t.includes(from)) continue;
      if (t.split(from).length - 1 !== 1) throw new Error(`${v.name}: "${from.slice(0, 40)}" matches ${t.split(from).length - 1} times in ${m}`);
      fs.writeFileSync(f, t.replace(from, to));
      touched++;
    }
    if (!touched) throw new Error(`${v.name}: no module contains "${from.slice(0, 40)}" - the preview would have shown the current game`);
  }
  const html = path.join(tmp, v.name + '.html');
  execFileSync('python3', [path.join(ROOT, 'tools', 'bundle.py'), '--src', dir, '-o', html],
    { env: { ...process.env }, stdio: 'pipe' });
  built.push(v.name);
  console.log('built   ' + v.name + '  ' + v.note);
}

const shots = [];
try {
  await send('Runtime.enable');
  await send('Page.enable');
  for (const name of built) {
    const file = path.join(tmp, name + '.html');
    await send('Page.navigate', { url: 'file://' + file + '#demo' });
    await sleep(2600);
    const geom = await ev(`(function () {
      var G = ASS.G;
      if (!G) return null;
      ASS.newGame(); G.state = 'playing'; G.timer = 0;
      G.noMarch = true; G.noBombs = true; G.noFlyby = true; G.px = 640; G.throwT = 0; G.shots.length = 0;
      var r = ASS.cv.getBoundingClientRect(), k = r.width / ASS.W;
      var x0 = 640 - 78, y0 = ASS.PLAYER_Y - 66, w = 156, h = (ASS.GROUND + 18) - y0;
      return { x: r.left + x0 * k, y: r.top + y0 * k, w: w * k, h: h * k, ok: true };
    })()`);
    if (!geom || !geom.ok) { console.log('FAILED  ' + name + ' did not boot'); continue; }
    await sleep(80);
    const shot = await send('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: true,
      clip: { x: geom.x, y: geom.y, width: geom.w, height: geom.h, scale: 4 },
    });
    const out = 'shots/preview-' + name + '.png';
    fs.writeFileSync(path.join(ROOT, out), Buffer.from(shot.data, 'base64'));
    shots.push({ name, out, note: variants.find((v) => v.name === name).note });
    console.log('wrote   ' + out);
  }
  const sheet = ['<!doctype html><meta charset="utf-8"><title>thrower previews</title>',
    '<style>body{background:#141019;color:#eee;font:14px/1.5 system-ui;margin:24px}',
    'h1{font-size:18px}section{display:inline-block;margin:0 18px 24px 0;vertical-align:top}',
    'img{width:336px;image-rendering:pixelated;border:1px solid #3a3346}p{max-width:336px;color:#b9b2c6}</style>',
    '<h1>Proposals, rendered before anything was changed</h1>',
    '<p>Each image is built from a private copy of <code>src/</code>. The game files were not modified to make these.</p>'].concat(
    shots.map((s) => `<section><img src="${path.basename(s.out)}" alt="${s.name}"><p><b>${s.name}</b><br>${s.note}</p></section>`)).join(String.fromCharCode(10));
  writeFileSync(path.join(ROOT, 'shots/preview-sheet.html'), sheet);
  console.log('sheet   shots/preview-sheet.html');
} finally {
  chrome.kill('SIGTERM');
  await sleep(400);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {}
  try { rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
}
