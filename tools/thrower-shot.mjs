#!/usr/bin/env node
/* Screenshot the thrower at several pose states (idle, mid-swing,
   follow-through) into shots/ so the arm sweep can be compared as pictures.

     node tools/thrower-shot.mjs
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

/* Screenshot just the thrower + bowl, upscaled, so the figure can be judged
   on its own. Two poses: idle, and frozen mid-throw (paused holds the frame). */
const shots = [
  { name: 'shots/fork-thrower-idle.png', pose: `G.state = 'playing'; G.throwT = 0;` },
  { name: 'shots/fork-thrower-throw.png', pose: `G.state = 'paused'; G.throwT = ASS.THROW_T * 0.55;` },
];
try {
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url: 'file://' + path.resolve(PAGE) + '#demo' });
  await sleep(2600);
  await ev(`(function () {
    var G = ASS.G;
    ASS.newGame(); G.state = 'playing'; G.timer = 0;
    G.noMarch = true; G.noBombs = true; G.noFlyby = true;
    G.px = 640; G.shots.length = 0;
    return true;
  })()`);
  for (const s of shots) {
    const geom = await ev(`(function () {
      var G = ASS.G;
      ${s.pose}
      var r = ASS.cv.getBoundingClientRect();
      var k = r.width / ASS.W;
      var x0 = 640 - 78, y0 = ASS.PLAYER_Y - ASS.FIG_H - 26, w = 156, h = (ASS.GROUND + 18) - y0;
      return { x: r.left + x0 * k, y: r.top + y0 * k, w: w * k, h: h * k,
               state: G.state, throwT: Math.round(G.throwT * 100) / 100 };
    })()`);
    await sleep(80);
    const shot = await send('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: true,
      clip: { x: geom.x, y: geom.y, width: geom.w, height: geom.h, scale: 4 },
    });
    fs.writeFileSync(path.join(ROOT, s.name), Buffer.from(shot.data, 'base64'));
    console.log('wrote ' + s.name + '  pose state=' + geom.state + ' throwT=' + geom.throwT +
      '  crop=' + Math.round(geom.w) + 'x' + Math.round(geom.h) + ' css px at 4x');
  }
  console.log('region: x 562..718, y ' + (await ev('ASS.PLAYER_Y - ASS.FIG_H - 26')) + '..' + (await ev('ASS.GROUND + 18')) + ' world px');
} finally {
  chrome.kill('SIGTERM');
  await sleep(400);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {}
}
