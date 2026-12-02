#!/usr/bin/env node
/* Write the six faces into one contact sheet (shots/fork-face.png) for
   side-by-side review, using the same page boot the probes use.

     node tools/face-sheet.mjs
*/
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = process.env.PAGE || path.join(ROOT, 'assinvaders.html');
const KIND = process.argv[2] || 'peach';
const PORT = 8173;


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
  const url = await ev(`(function () {
    var kinds = ['peach','gum','ruddy','trucker','boss'], Z = 3, x = 40, wide = 40, rowH = 0;
    kinds.forEach(function (k) { var S = SKIN.SPEC[k]; wide += S.w * Z; rowH = Math.max(rowH, S.h * Z); });
    var cv = document.createElement('canvas'); cv.width = wide; cv.height = rowH * 3 + 24;
    /* three rows, because there are now three faces to compare: idle, the
       blink that marches across the wall on the beat, and the grimace an arse
       wears for half a second after it drops a poop. Left column is female
       (peach, gum), then male (ruddy, trucker), then the boss. */
    var c = cv.getContext('2d'); c.imageSmoothingEnabled = false;
    c.fillStyle = '#232a31'; c.fillRect(0, 0, wide, cv.height);

    ['idle', 'on the beat', 'just dropped one'].forEach(function (lab, i) {
      c.fillStyle = '#f2e8d8'; c.font = '600 20px system-ui, sans-serif';
      c.fillText(lab, 4, i * (rowH + 12) + 26);
    });
    kinds.forEach(function (k) {
      var S = SKIN.SPEC[k];
      [0, 1, 2].forEach(function (fr) {
        var s = SKIN.render(k, fr);
        var dx = x, dy = fr * (rowH + 12);
        c.drawImage(s.cv, dx, dy, S.w * Z, S.h * Z);
      });
      x += S.w * Z;
    });
    return cv.toDataURL('image/png');
  })()`);
  fs.writeFileSync('shots/fork-face.png', Buffer.from(url.split(',')[1], 'base64'));
  console.log('wrote shots/fork-face.png');
} finally {
  chrome.kill('SIGTERM');
  await sleep(400);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {}
}
