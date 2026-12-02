#!/usr/bin/env node
/* Walk a vertical scan line and classify each row as ink, porcelain or
   other, so the hip/porcelain boundary of a figure is a list of rows rather than
   an opinion. Used to settle where a body ends and the toilet begins.

     node tools/hip-probe.mjs [kind]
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

try {
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url: 'file://' + path.resolve(PAGE) });
  await sleep(2500);
  const out = await ev(`(function () {
    var G = ASS.G, NL2 = String.fromCharCode(10);
    ASS.newGame(); G.state = 'playing'; G.timer = 0;
    G.noMarch = true; G.noBombs = true; G.px = 640; G.throwT = 0; G.shots.length = 0;
    ASS.render(ASS.cv.getContext('2d'));
    var cx = ASS.cv.getContext('2d'), d = cx.getImageData(0, 0, ASS.cv.width, ASS.cv.height).data, D = ASS.DPR;
    function rgb(x, y) {
      var i = ((Math.round(y * D) * ASS.cv.width) + Math.round(x * D)) * 4;
      return [d[i], d[i + 1], d[i + 2]];
    }
    function name(v) {
      var r = v[0], g = v[1], b = v[2];
      if (r > 92 && r < 142 && g > 104 && g < 152 && b < 108) return 'SHORTS';
      if (Math.abs(r - 95) < 16 && Math.abs(g - 118) < 16 && Math.abs(b - 136) < 16) return 'bowl-shadow';
      if (b > 150 && r > 170) return 'porcelain';
      if (r > 195 && g > 160 && g < 200 && b < 115) return 'singlet';
      if (r < 70 && g < 55) return 'ink';
      if (b > 140 && g > 140) return 'water/sky';
      return 'other ' + v.join(',');
    }
    var rows = [];
    [590, 594, 598, 602, 606, 610].forEach(function (y) {
      var line = 'y=' + y + ' ';
      [-46, -42, -38, -34, -30, -24, 24, 30, 34, 38, 42, 46].forEach(function (dx) {
        line += dx + ':' + name(rgb(640 + dx, y)).slice(0, 6) + ' ';
      });
      rows.push(line);
    });
    return 'what is actually on top at the hip line' + NL2 + rows.join(NL2);
  })()`);
  console.log(out);
} finally {
  chrome.kill('SIGTERM');
  await sleep(400);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {}
}
