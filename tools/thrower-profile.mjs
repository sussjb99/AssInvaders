#!/usr/bin/env node
/* Count the thrower's pixels beside the porcelain row by row - the
   boxers-clip problem: at one point his legs were drawn inside the toilet and the
   count here went to zero where it should not have.

     node tools/thrower-profile.mjs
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
    function man(x, y) {
      var i = ((Math.round(y * D) * ASS.cv.width) + Math.round(x * D)) * 4;
      var r = d[i], g = d[i + 1], b = d[i + 2];
      if (r > 195 && g > 160 && g < 200 && b < 115) return 'S';           /* singlet */
      if (r > 75 && r < 125 && g > 95 && g < 140 && b > 115 && b < 160) return 'B';  /* boxers */
      if (r > 195 && g > 105 && g < 150 && b < 90) return 'K';            /* skin */
      return null;
    }
    var rows = [], flank = 0;
    for (var y = ASS.PLAYER_Y - ASS.FIG_H - 8; y <= ASS.GROUND - 20; y += 4) {
      var lo = null, hi = null, nB = 0, fl = 0;
      for (var dx = -60; dx <= 60; dx++) {
        var k = man(640 + dx, y);
        if (!k) continue;
        if (lo === null) lo = dx;
        hi = dx;
        if (k === 'B') { nB++; if (Math.abs(dx) >= 33 && Math.abs(dx) <= 50) fl++; }
      }
      if (y >= 588 && y <= 612) flank += fl;
      rows.push('y=' + y + '  ' + (lo === null ? 'nothing' : (hi - lo + 1) + ' px wide, x ' + lo + '..' + hi) +
        (nB ? '   boxers:' + nB + (fl ? ' (outside the rim:' + fl + ')' : '') : ''));
    }
    return 'the seated silhouette, row by row (man colours only)' + NL2 + rows.join(NL2) + NL2 +
      'boxers pixels beside the porcelain between y 588 and 612: ' + flank;
  })()`);
  console.log(out);
} finally {
  chrome.kill('SIGTERM');
  await sleep(400);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {}
}
