#!/usr/bin/env node
/* Step twelve thousand frames hunting for a timer that goes negative -
   the class of bug where a `while (t > 0)` loop or a countdown underflows and the
   game keeps a dead object alive. Prints the deepest sink of every timer it
   watches.

     node tools/timer-trap.mjs
*/
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = process.env.PAGE || path.join(ROOT, 'assinvaders.html');
const KIND = process.argv[2] || 'peach';
const PORT = 8186;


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

const NL = String.fromCharCode(10);
async function claim(name, body) {
  let val;
  try {
    val = await Promise.race([
      ev('(function () { ' + body + ' })()'),
      new Promise((res) => setTimeout(() => res('<timed out>'), 20000)),
    ]);
  } catch (e) { val = 'ERROR ' + e.message.split(NL)[0]; }
  console.log(name.padEnd(34) + ' ' + val);
}

try {
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url: 'file://' + path.resolve(PAGE) + '#demo' });
  await sleep(2500);
  const out = await ev(`(function () {
    var G = ASS.G, hits = [];
    var NL2 = String.fromCharCode(10);
    function watch(key) {
      var v = G[key];
      Object.defineProperty(G, key, {
        get: function () { return v; },
        set: function (x) {
          if (typeof x === 'number' && x < -0.0001 && hits.length < 5) {
            var where = String(new Error().stack || '').split(NL2).slice(1, 4).join('  <-  ');
            hits.push(key + ' written as ' + x.toFixed(4) + ' in state ' + G.state + '  ' + where);
          }
          v = x;
        },
        configurable: true
      });
    }
    watch('timer'); watch('stink'); watch('shake'); watch('comboT');
    for (var i = 0; i < 12000; i++) {
      if (G.state === 'playing') ASS.autopilot();
      ASS.simulate(1 / 60);
      if (G.state === 'gameover') { ASS.newGame(); G.state = 'ready'; G.timer = 0.2; }
      if (hits.length >= 5) break;
    }
    return hits.length ? hits.join(' ||| ') : 'nothing wrote a negative timer in 12000 stepped frames';
  })()`);
  console.log(String(out).split(' ||| ').join(NL));
} finally {
  chrome.kill('SIGTERM');
  await sleep(400);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {}
}
