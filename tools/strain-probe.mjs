#!/usr/bin/env node
/* Drop a poop past a rank and print the strain values with the
   straining flag, frame by frame: the faces that "strain when a poop falls past
   them" are a number here, not an impression.

     node tools/strain-probe.mjs
*/
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = process.env.PAGE || path.join(ROOT, 'assinvaders.html');
const KIND = process.argv[2] || 'peach';
const PORT = 8184;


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
    ASS.newGame();
    var G = ASS.G, log = [];
    G.state = 'playing'; G.timer = 0; G.noMarch = true; G.noBombs = false; G.bombs.length = 0;
    var guard = 0;
    while (G.bombs.length === 0 && guard++ < 4000) ASS.simulate(1 / 60);
    var s0 = 0, held = 0;
    for (var i = 0; i < G.inv.length; i++) if (G.inv[i].strain > 0) { s0++; held = G.inv[i].strain; }
    log.push('guard=' + guard + ' state=' + G.state + ' bombs=' + G.bombs.length + ' straining=' + s0 + ' held=' + held.toFixed(2));
    var marks = [];
    for (var m = 0; m < 200; m++) {
      ASS.simulate(1 / 60);
      if (m % 40 === 0) {
        var st = 0;
        for (var j = 0; j < G.inv.length; j++) if (G.inv[j].strain > 0) st++;
        marks.push('m' + m + ' state=' + G.state + ' bombs=' + G.bombs.length + ' alive=' + G.alive + ' straining=' + st);
      }
    }
    var st2 = [], rows = [];
    for (var k = 0; k < G.inv.length; k++) if (G.inv[k].strain > 0) { st2.push(G.inv[k].strain.toFixed(2)); rows.push('r' + G.inv[k].row + 'c' + G.inv[k].col); }
    log.push(marks.join(' | '));
    log.push('after: straining=' + st2.length + ' strain values ' + st2.join(',') + ' at ' + rows.join(',') + ' state=' + G.state + ' lives=' + G.lives + ' wave=' + G.wave);
    ASS.newGame();
    return log.join(String.fromCharCode(10));
  })()`);
  console.log(out);
} finally {
  chrome.kill('SIGTERM');
  await sleep(400);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {}
}
