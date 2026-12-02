#!/usr/bin/env node
/* Dump the sprite records the game is holding: canvas size, padding,
   supersample factor and world size for every key. The arithmetic behind
   `disintegrate`'s source rectangles is this shape, so this is what to read when a
   draw call lands in the wrong place.

     node tools/sprite-probe.mjs
*/
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = process.env.PAGE || path.join(ROOT, 'assinvaders.html');
const KIND = process.argv[2] || 'peach';
const PORT = 8175;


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
    var sp = ART.plungerShot(), W = sp.cv.width, H = sp.cv.height, pad = sp.pad * SSX;
    var SSX = 2;
    var d = sp.cv.getContext('2d').getImageData(0, 0, W, H).data, rows = [];
    var lo = 0, hi = 0;
    for (var y = 0; y < H; y++) {
      var n = 0, a = -1, b = -1;
      for (var x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 90) { n++; if (a < 0) a = x; b = x; }
      rows.push(n);
      if (n && !lo) lo = y;
      if (n) hi = y;
    }
    return { W: W, H: H, pad: sp.pad, lo: lo, hi: hi, rows: rows.filter(function (v, y) { return y >= lo && y <= hi; }) };
  })()`);
  const out2 = await ev(`(function () {
    var sp = ART.plungerShot(), W = sp.cv.width, H = sp.cv.height;
    var info = { SCALE: (ART.SCALE || 0), w: sp.w, h: sp.h, pad: sp.pad, cw: W, ch: H,
                 tp: (function () { var t = ART.tp(0); return t.cv.width + 'x' + t.cv.height; })() };
    console.log(JSON.stringify(info));
    var d = sp.cv.getContext('2d').getImageData(0, 0, W, H).data;
    var lines = [];
    for (var y = 0; y < H; y += 3) {
      var row = '';
      for (var x = 0; x < W; x += 2) {
        var i = (y * W + x) * 4, a = d[i + 3];
        if (a < 40) { row += ' '; continue; }
        var lum = 0.299*d[i] + 0.587*d[i+1] + 0.114*d[i+2];
        row += lum < 70 ? '#' : (lum < 150 ? '+' : (lum < 210 ? 'o' : 'O'));
      }
      lines.push(row);
    }
    return JSON.stringify(info) + String.fromCharCode(10) + lines.join(String.fromCharCode(10));
  })()`);
  console.log(out2);
} finally {
  chrome.kill('SIGTERM');
  await sleep(400);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {}
}
