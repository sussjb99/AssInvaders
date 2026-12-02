#!/usr/bin/env node
/* Settle one question per browser eval.

   A code review produces findings, and a finding that was never measured is
   just a guess. Each claim here is a named snippet evaluated once against the
   live page with a 20 s timeout, printed as a table, so "does the pause button
   really hold the flyby?" is answered by the running game instead of by reading
   the source and hoping.

     node tools/verify-findings.mjs

   The claim list IS the file: add the question, run it, then decide whether the
   finding is a bug. PAGE=… runs against another build.
*/
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = process.env.PAGE || path.join(ROOT, 'assinvaders.html');
const PORT = 8183;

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
  await send('Page.navigate', { url: 'file://' + path.resolve(PAGE) });
  await sleep(2500);

  await claim('loaded', 'return typeof ASS + " " + (ASS && ASS.G && ASS.G.state);');
  await claim('H1 pause button click', `
    ASS.newGame(); ASS.G.state = 'playing';
    var b = document.querySelector('#bar button[data-act="pause"]');
    if (!b) return 'no such button in the DOM';
    b.click(); ASS.simulate(1/60);
    return 'state=' + ASS.G.state + ' (pause would be "paused"); listener count unknown but state says it all';`);
  await claim('H1 quit button click', `
    ASS.newGame(); ASS.G.state = 'playing';
    var b = document.querySelector('#bar button[data-act="quit"]');
    if (!b) return 'no such button';
    b.click(); ASS.simulate(1/60);
    return 'state=' + ASS.G.state + ' quitMsg=' + ASS.G.quitMsg;`);
  await claim('H1 pad FIRE click (contrast)', `
    ASS.newGame(); ASS.G.state = 'playing'; ASS.G.shots.length = 0;
    var b = document.querySelector('#pad button[data-act="fire"]');
    if (!b) return 'no pad button';
    b.click();
    return 'shots=' + ASS.G.shots.length;`);
  await claim('M6 arses on the field', `
    ASS.newGame();
    return G_ = ASS.G.inv.length + ' live arses; the title text says 55';`);
  await claim('M7 danger line, frame 1', `
    ASS.newGame(); ASS.G.state = 'playing'; ASS.G.timer = 0; ASS.simulate(1/60);
    ASS.render(ASS.cv.getContext('2d'));
    var d = ASS.cv.getContext('2d').getImageData(0, Math.round(ASS.INVADE_Y * ASS.DPR), ASS.cv.width, 1).data;
    var red = 0;
    for (var x = 0; x < ASS.cv.width; x++) { var i = x*4; if (d[i] > 120 && d[i+1] < 90 && d[i+2] < 90) red++; }
    var maxy = 0; for (var q = 0; q < ASS.G.inv.length; q++) maxy = Math.max(maxy, ASS.G.inv[q].y + (ASS.G.inv[q].h || 0));
    return red + ' red px on the line row; formation bottom ' + Math.round(maxy) + ' vs INVADE_Y ' + ASS.INVADE_Y;`);
  await claim('M3 pause freezes the flyby?', `
    var G = ASS.G;
    ASS.newGame(); G.state = 'playing'; G.timer = 0;
    G.my = { on: true, kind: 'toilet', x: -80, y: 88, dir: 1, bonus: 500 };
    G.combo = 3; G.comboT = 2.0;
    G.words.push({ x: 640, y: 300, txt: 'x3', col: '#fff', t: 1.0 });
    ASS.act('pause');
    var x0 = G.my.on, c0 = G.comboT, w0 = G.words.length;
    for (var i = 0; i < 400; i++) ASS.simulate(1/60);
    ASS.act('pause');
    return 'my.on ' + x0 + '->' + G.my.on + ', comboT ' + c0.toFixed(2) + '->' + G.comboT.toFixed(2) + ', words ' + w0 + '->' + G.words.length;`);
  await claim('M4 drag while paused', `
    var G = ASS.G;
    ASS.newGame(); G.state = 'playing'; ASS.act('pause');
    var p0 = G.px;
    ASS.cv.dispatchEvent(new PointerEvent('pointermove', { buttons: 1, clientX: 1200, clientY: 600, bubbles: true }));
    var out = 'px ' + Math.round(p0) + ' -> ' + Math.round(G.px) + ' while state=' + G.state;
    ASS.act('pause');
    return out;`);
  await claim('L1 group fart at the title', `
    var G = ASS.G;
    ASS.newGame(); G.state = 'title'; G.shake = 0; G.parts.length = 0;
    ASS.act('group');
    return 'shake=' + G.shake.toFixed(2) + ' parts=' + G.parts.length + ' state=' + G.state;`);
  await claim('L2 invasion flag survives newGame', `
    var G = ASS.G;
    ASS.newGame(); G.invasion = true; ASS.newGame();
    return 'G.invasion after newGame = ' + G.invasion;`);
  await claim('L3 flyby after quit', `
    var G = ASS.G;
    ASS.newGame(); G.state = 'playing';
    G.my = { on: true, kind: 'toilet', x: 640, y: 88, dir: 1, bonus: 100 };
    ASS.act('quit');
    return 'state=' + G.state + ' my.on=' + G.my.on + ' grid at ' + Math.round(G.gx) + ',' + Math.round(G.gy);`);
  await claim('L6 how deep do bombs sink', `
    var G = ASS.G;
    ASS.newGame(); G.state = 'playing'; G.timer = 0; G.bombs.length = 0;
    G.bombs.push({ x: 300, y: 200, vy: 90, k: 'turd', t: 0, f: 0 });
    var deep = 0, h = 0;
    for (var i = 0; i < 400 && G.bombs.length; i++) {
      ASS.simulate(1/60);
      if (G.bombs.length) { deep = Math.max(deep, G.bombs[0].y); h = G.bombs[0].h || h; }
    }
    return 'deepest top ' + Math.round(deep) + ', GROUND ' + ASS.GROUND + ' -> sunk ' + Math.round(deep - ASS.GROUND) + ' px (sprite h ' + Math.round(h) + ')';`);
} finally {
  chrome.kill('SIGTERM');
  await sleep(400);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {}
}
