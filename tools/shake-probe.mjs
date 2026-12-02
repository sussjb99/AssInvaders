#!/usr/bin/env node
/* Take a hit and print `G.shake` and `G.stink` frame by frame after
   it, so the decay curve of the screen shake is measurable - and a shake that
   never decays, or decays in three frames, is caught here.

     node tools/shake-probe.mjs
*/
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = process.env.PAGE || path.join(ROOT, 'assinvaders.html');
const KIND = process.argv[2] || 'peach';
const PORT = 8180;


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
    var G = ASS.G, trace = [];
    G.state = 'playing'; G.timer = 0; G.bombs.length = 0;
    G.bombs.push({ x: G.px, y: ASS.PLAYER_Y - ASS.FIG_H - 4, vy: 30, k: 'turd', t: 0, f: 0 });
    var f = 0;
    while (f++ < 400 && G.state === 'playing') ASS.simulate(1 / 60);
    trace.push('after the hit: state=' + G.state + ' shake=' + G.shake.toFixed(4) + ' stink=' + G.stink.toFixed(4));
    for (var i = 0; i < 12; i++) {
      ASS.simulate(1 / 60);
      trace.push('frame +' + (i + 1) + ' state=' + G.state + ' shake=' + G.shake.toFixed(5) + ' stink=' + G.stink.toFixed(5) + ' timer=' + G.timer.toFixed(5));
    }
    ASS.newGame();
    return trace.join(' | ');
  })()`);
  console.log(out);
} finally {
  chrome.kill('SIGTERM');
  await sleep(400);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {}
}
