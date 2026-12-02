#!/usr/bin/env node
/* Dump umbrella cover cell by cell before and after a bomb, and after
   a blast at the edge: the 280-cell mask is the umbrella's whole personality, so
   this is how its damage was checked against what is drawn.

     node tools/umbrella-probe.mjs
*/
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = process.env.PAGE || path.join(ROOT, 'assinvaders.html');
const KIND = process.argv[2] || 'peach';
const PORT = 8178;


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

try {
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.navigate', { url: 'file://' + path.resolve(PAGE) });
  await sleep(2400);
  const out = await ev(`(function () {
    ASS.newGame();
    var G = ASS.G, c = ASS.ctx();
    var headTop = ASS.PLAYER_Y - ASS.FIG_H;
    var rows = G.umb.map(function (u) {
      var top = -1, bot = -1, solidCols = {};
      for (var r = 0; r < ASS.UMB_ROWS; r++) for (var cc = 0; cc < ASS.UMB_COLS; cc++) {
        if (!u.cells[r * ASS.UMB_COLS + cc]) continue;
        if (top < 0) top = r; bot = r;
        solidCols[cc] = 1;
      }
      var cs = Object.keys(solidCols).map(Number);
      var lo = u.x + cs[0] * u.cw, hi = u.x + (cs[cs.length - 1] + 1) * u.cw;
      return { x: Math.round(u.x), y: Math.round(u.y), w: Math.round(u.w), h: Math.round(u.h),
               canopyTop: Math.round(u.y + top * u.ch), canopyBot: Math.round(u.y + (bot + 1) * u.ch),
               clothFrom: Math.round(lo), clothTo: Math.round(hi),
               underHead: (u.y + top * u.ch) < headTop ? 1 : 0 };
    });
    var u1 = G.umb[1];
    var hits = [];
    var midY = u1.canopyTop + (u1.canopyBot - u1.canopyTop) * 0.62;
    for (var k = -3; k <= 3; k++) hits.push(ASS.blastUmbrella(u1, u1.x + u1.w / 2 + k * 7, midY, 10));
    var info = { x: Math.round(u1.x), y: Math.round(u1.y), w: u1.w, h: u1.h,
                 cw: +u1.cw.toFixed(2), ch: +u1.ch.toFixed(2), canopyTop: u1.canopyTop,
                 canopyBot: u1.canopyBot, midY: Math.round(midY), total: ASS.umbTotal(u1), hits: hits };
    var DIAG = JSON.stringify(info);
    /* who wins when a poop falls straight down the middle of an umbrella? */
    var u = G.umb[1];
    G.state = 'playing'; G.timer = 0; G.noMarch = true; G.noBombs = true; G.bombs.length = 0;
    G.px = u.x + u.w / 2;
    G.bombs.push({ x: u.x + u.w / 2, y: u.y - 24, vy: 60, k: 'turd', t: 0, f: 0 });
    var steps = 0, trace = [];
    while (steps++ < 200 && G.state === 'playing') {
      ASS.simulate(1 / 60);
      var b = G.bombs[0];
      if (b && (steps % 20 === 0)) trace.push('y=' + Math.round(b.y));
      if (!b) break;
    }
    var caught = !G.bombs.length && G.state === 'playing';
    var res = { headTop: headTop, ground: ASS.GROUND, rows: rows, caught: caught,
                state: G.state, why: G.deathWhy, steps: steps, trace: trace.join(' ') };
    ASS.newGame();
    res.diag = DIAG;
    return JSON.stringify(res, null, 1);
  })()`);
  console.log(out);
} finally {
  chrome.kill('SIGTERM');
  await sleep(400);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {}
}
