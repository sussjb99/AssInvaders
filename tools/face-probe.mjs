#!/usr/bin/env node
/* Read the six rank faces out of the live sprites: brow and lash band
   heights, the lower-face width at the sides and the centre, per kind. That is how
   the gritted-teeth trucker and the gaping BIG BERHA got settled - each face is
   printed, so a change to one is visible as a number rather than a vibe.

     node tools/face-probe.mjs [kind]
*/
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = process.env.PAGE || path.join(ROOT, 'assinvaders.html');
const KIND = process.argv[2] || 'peach';
const PORT = 8177;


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
    var r = [];
    ['peach','gum','ruddy','trucker'].forEach(function (k) {
      var s = SKIN.render(k, 0), W = s.cv.width, H = s.cv.height;
      var d = s.cv.getContext('2d').getImageData(0, 0, W, H).data;
      var isW = function (i) { return d[i] >= 236 && d[i+1] >= 228 && d[i+2] >= 205 && d[i+3] > 200; };
      var isD = function (i) { return d[i+3] > 90 && (0.299*d[i] + 0.587*d[i+1] + 0.114*d[i+2]) < 96; };
      var eyeTop = H;
      for (var y = 0; y < H * 0.6; y++) for (var x = 0; x < W; x++) if (isW((y * W + x) * 4) && y < eyeTop) eyeTop = y;
      /* strokes, not ink: how many separate dark runs cross a thin band */
      var runsMax = 0;
      for (var yb = eyeTop - 12; yb <= eyeTop - 7; yb++) {
        var runs = 0, inRun = false;
        for (var xb = 0; xb < W; xb++) {
          var on = isD((yb * W + xb) * 4);
          if (on && !inRun) { runs++; inRun = true; } else if (!on) inRun = false;
        }
        if (runs > runsMax) runsMax = runs;
      }
      /* the shade of the lower cheek: stubble is a wash of dark dots, so the
         MEAN tone there is darker, whatever the outline is doing */
      function lumBand(x0, x1, y0, y1) {
        var sm = 0, nn = 0;
        for (var yy = Math.round(H * y0); yy < Math.round(H * y1); yy++)
          for (var xx = Math.round(W * x0); xx < Math.round(W * x1); xx++) {
            var ii = (yy * W + xx) * 4;
            if (d[ii + 3] < 90) continue;
            sm += 0.299*d[ii] + 0.587*d[ii+1] + 0.114*d[ii+2]; nn++;
          }
        return nn ? Math.round(sm / nn) : -1;
      }
      r.push(k + ' jawLum=' + (lumBand(0.20, 0.36, 0.74, 0.86) + '/' + lumBand(0.64, 0.80, 0.74, 0.86)) +
             ' chinLum=' + lumBand(0.40, 0.60, 0.82, 0.92));
      var sum = 0, n2 = 0;
      for (var yc = Math.round(H * 0.80); yc < Math.round(H * 0.90); yc++)
        for (var xc = Math.round(W * 0.16); xc < Math.round(W * 0.84); xc++) {
          var ic = (yc * W + xc) * 4;
          if (d[ic + 3] < 90) continue;
          sum += 0.299*d[ic] + 0.587*d[ic+1] + 0.114*d[ic+2]; n2++;
        }
      var cheek = n2 ? Math.round(sum / n2) : -1;
      var hiBand = 0;
      for (var yh = eyeTop - 24; yh <= eyeTop - 12; yh++)
        for (var xh = 0; xh < W; xh++) if (isD((yh * W + xh) * 4)) hiBand++;
      /* the red of the lip line, and speckled ink (a dark pixel whose four
         neighbours are light) which is what stipple is and line-work is not */
      var lipRed = 0, speck = 0;
      for (var yl = Math.round(H * 0.60); yl < Math.round(H * 0.86); yl++)
        for (var xl = Math.round(W * 0.26); xl < Math.round(W * 0.74); xl++) {
          var il = (yl * W + xl) * 4;
          if (d[il + 3] < 90) continue;
          if (d[il] - d[il+1] >= 42 && d[il] - d[il+2] >= 30) lipRed++;
          var up = (yl > 0 ? il - W * 4 : il), dn = il + W * 4, lf = il - 4, rt = il + 4;
          var dark = 0.299*d[il] + 0.587*d[il+1] + 0.114*d[il+2] < 110;
          function lt(i2) { var v = 0.299*d[i2] + 0.587*d[i2+1] + 0.114*d[i2+2]; return d[i2+3] > 90 && v >= 150; }
          if (dark && lt(up) && lt(dn) && lt(lf) && lt(rt)) speck++;
        }
      var foldInk = 0;
      for (var yf = Math.round(H * 0.58); yf < Math.round(H * 0.76); yf++)
        for (var xf = 0; xf < W; xf++) {
          var if2 = (yf * W + xf) * 4;
          if (d[if2 + 3] > 90 && (0.299*d[if2] + 0.587*d[if2+1] + 0.114*d[if2+2]) < 92) foldInk++;
        }
      r.push(k + ' foldInk=' + foldInk + ' lipRed=' + lipRed + ' speck=' + speck + ' sex=' + SKIN.SPEC[k].sex + ' lashRuns=' + runsMax + ' inkAboveBrow=' + hiBand + ' cheekLum=' + cheek);
      var bands = [];
      for (var b = 0; b < 5; b++) {
        var y0 = eyeTop - 4 * (b + 1), y1 = eyeTop - 4 * b, n = 0;
        for (var y2 = Math.max(0, y0); y2 < Math.max(0, y1); y2++)
          for (var x2 = 0; x2 < W; x2++) if (isD((y2 * W + x2) * 4)) n++;
        bands.push(n);
      }
      /* lower face, split centre / sides, below the mouth band */
      var side = 0, ctr = 0, yA = Math.round(H * 0.78), yB = Math.round(H * 0.93), mid = W / 2;
      for (var y3 = yA; y3 < yB; y3++) for (var x3 = 0; x3 < W; x3++) {
        if (!isD((y3 * W + x3) * 4)) continue;
        if (Math.abs(x3 - mid) > W * 0.16) side++; else ctr++;
      }
      r.push(k + ' brow/lash bands(0-4,4-8,8-12,12-16,16-20 above eye) ' + bands.join(' ') +
             '  lowerface side=' + side + ' ctr=' + ctr);
    });
    return r.join(String.fromCharCode(10));
  })()`);
  console.log(out);
} finally {
  chrome.kill('SIGTERM');
  await sleep(400);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {}
}
