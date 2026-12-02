#!/usr/bin/env node
/* Print the thrower's geometry: PLAYER_Y, GROUND, FIG_H and the pixel
   region his body occupies, so a change to one of them shows up as a gap or an
   overlap against the porcelain.

     node tools/thrower-map.mjs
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

const NL = String.fromCharCode(10);
try {
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url: 'file://' + path.resolve(PAGE) });
  await sleep(2500);
  const out = await ev(`(function () {
    var G = ASS.G, NL = String.fromCharCode(10);
    ASS.newGame(); G.state = 'playing'; G.timer = 0; G.noMarch = true; G.noBombs = true;
    G.throwT = 0; G.px = 640;
    ASS.render(ASS.cv.getContext('2d'));
    var d = ASS.cv.getContext('2d').getImageData(0, 0, ASS.cv.width, ASS.cv.height).data;
    var D = ASS.DPR;
    function cls(x, y) {
      var i = ((Math.round(y * D) * ASS.cv.width) + Math.round(x * D)) * 4;
      var r = d[i], g = d[i + 1], b = d[i + 2], a = d[i + 3];
      if (a < 40) return '.';
      if (r < 70 && g < 55 && b < 45) return 'I';                    /* ink */
      if (r > 190 && g > 200 && b > 210) return 'P';                 /* porcelain */
      if (b > r && b > 110 && g > 90) return 'p';                    /* shaded porcelain / water */
      if (r > 190 && g > 140 && g < 200 && b < 120) return 'w';      /* wood / pale shirt */
      if (r > 190 && g > 105 && g < 150 && b < 110) return 's';      /* singlet tan */
      if (r > 180 && g > 90 && b < 90) return 'S';                   /* skin */
      if (r > 60 && r < 130 && g > 40 && g < 90) return 'h';         /* hair */
      return '?';
    }
    var x0 = G.px - 70, x1 = G.px + 70, y0 = ASS.PLAYER_Y - ASS.FIG_H - 14, y1 = ASS.GROUND + 14;
    var rows = [];
    for (var y = y0; y <= y1; y += 3) {
      var line = '';
      for (var x = x0; x <= x1; x += 3) line += cls(x, y);
      rows.push(String(Math.round(y)).padStart(4) + ' ' + line);
    }
    var widths = [];
    for (var yy = ASS.PLAYER_Y - ASS.FIG_H; yy <= ASS.GROUND; yy += 6) {
      var lo = null, hi = null;
      for (var xx = G.px - 70; xx <= G.px + 70; xx++) {
        var k = cls(xx, yy);
        if (k !== '.') { if (lo === null) lo = xx; hi = xx; }
      }
      widths.push('y=' + yy + ' figure spans ' + (lo === null ? 'nothing' : (hi - lo + 1) + ' px'));
    }
    return 'legend . empty I ink P porcelain p porcelain-shaded w wood/shirt S skin h hair?' + NL +
      rows.join(NL) + NL + NL + widths.join(NL) +
      NL + 'PLAYER_Y=' + ASS.PLAYER_Y + ' GROUND=' + ASS.GROUND + ' FIG_H=' + ASS.FIG_H;
  })()`);
  console.log(out);
} finally {
  chrome.kill('SIGTERM');
  await sleep(400);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {}
}
