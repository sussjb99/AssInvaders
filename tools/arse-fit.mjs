#!/usr/bin/env node
/* Fit the sprite's SILHOUETTE to an anatomical width profile.

   "Does it read as a buttock" is mostly a contour question at 70 px: a waist
   that is cinched, a hip that flares to its widest point a little above the
   middle, a curve back in under the cheek, and two thighs that taper with a
   gap that opens and then closes again. Those are numbers, so measure them:
   half-width against height, against a reference table taken from standing
   rear-view proportions, and print where the drawing disagrees.

     node tools/arse-fit.mjs [kind]
*/
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = process.env.PAGE || path.join(ROOT, 'assinvaders.html');
const KIND = process.argv[2] || 'peach';
const PORT = 8171;

/* half-width as a fraction of the body's own bounding-box width, by height.
   Two targets, because "plumper" is a different body and pretending otherwise
   means fitting to a number that no longer describes what is being drawn:

     STANDARD - an average standing rear view: the thigh at the hem is about
       54% of the widest row.
     PLUMP - a heavier body: the hip mass is broader, and the thigh carries
       more fat so it tapers LESS, ending near 62% of the widest row. The
       game's cast is built to this one. */
const PROF = [[0.00, 0.280], [0.08, 0.340], [0.16, 0.400], [0.24, 0.450], [0.32, 0.485],
              [0.40, 0.500], [0.48, 0.492], [0.56, 0.470], [0.64, 0.435], [0.72, 0.385],
              [0.80, 0.335], [0.88, 0.300], [0.96, 0.270]];
const PLUMP = [[0.00, 0.300], [0.08, 0.365], [0.16, 0.425], [0.24, 0.468], [0.32, 0.494],
               [0.40, 0.505], [0.48, 0.496], [0.56, 0.474], [0.64, 0.446], [0.72, 0.406],
               [0.80, 0.368], [0.88, 0.336], [0.96, 0.312]];
/* midline gap half-width, only below the fold where the legs are apart.
   A heavier thigh means the legs touch lower down and the gap opens later. */
const GAP = [[0.74, 0.040], [0.80, 0.058], [0.86, 0.065], [0.92, 0.062], [0.96, 0.055]];
const GAPF = [[0.74, 0.030], [0.80, 0.046], [0.86, 0.058], [0.92, 0.064], [0.96, 0.065]];
const TARGET = process.env.THIN ? PROF : PLUMP;
const TARGETG = process.env.THIN ? GAP : GAPF;

const at = (tab, y) => {
  if (y <= tab[0][0]) return tab[0][1];
  for (let i = 1; i < tab.length; i++) {
    if (y <= tab[i][0]) {
      const a = tab[i - 1], b = tab[i], t = (y - a[0]) / (b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * t;
    }
  }
  return tab[tab.length - 1][1];
};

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

  const m = await ev(`(function () {
    var s = SKIN.render('${KIND}', 0);
    var W = s.cv.width, H = s.cv.height, d = s.cv.getContext('2d').getImageData(0, 0, W, H).data;
    var solid = function (x, y) { return d[(y * W + x) * 4 + 3] >= 40; };
    var x0 = W, x1 = -1, y0 = H, y1 = -1;
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) if (solid(x, y)) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    var bw = x1 - x0 + 1, bh = y1 - y0 + 1, cx = (x0 + x1) / 2;
    var rows = [];
    for (var i = 0; i <= 24; i++) {
      var fy = i / 24, yy = Math.round(y0 + fy * (y1 - y0));
      var half = 0, gap = null;
      for (var x = x0; x <= x1; x++) if (solid(x, yy)) { var hd = Math.abs(x - cx); if (hd > half) half = hd; }
      for (var a = 0; a <= Math.floor(bw / 2); a++) {
        var l = Math.round(cx - a), rr = Math.round(cx + a);
        if (solid(l, yy) || solid(rr, yy)) { gap = a / bw; break; }
      }
      rows.push({ fy: fy, half: half / bw, gap: gap });
    }
    return { bw: bw, bh: bh, box: s.w + 'x' + s.h, rows: rows };
  })()`);

  console.log(`=== ${KIND} ===  sprite ${m.box}  body bbox ${m.bw}x${m.bh}`);
  console.log(' height   drawn  target   delta   profile (target | drawn)');
  const rows2 = m.rows.filter((r) => r.fy >= 0.04);
  let se = 0, n = 0;
  for (const r of m.rows) {
    const want = at(TARGET, r.fy);
    const err = (r.half - want) / want;
    if (r.fy >= 0.04) { se += err * err; n++; }
    const bar = ' '.repeat(Math.round(r.half * 60)) + '|' +
                ' '.repeat(Math.max(0, Math.round(want * 60) - Math.round(r.half * 60)));
    const mark = Math.abs(err) > 0.06 ? ' <<<' : (Math.abs(err) > 0.03 ? ' <' : '');
    console.log(`  ${r.fy.toFixed(2)}   ${r.half.toFixed(3)}  ${want.toFixed(3)}  ${(err * 100).toFixed(1).padStart(5)}%  ${bar}${mark}`);
  }
  console.log(`  width profile RMS = ${(Math.sqrt(se / n) * 100).toFixed(1)}%  (vs ${process.env.THIN ? 'STANDARD' : 'PLUMP'}; standard RMS ${(Math.sqrt(rows2.reduce((a2, r2) => a2 + Math.pow((r2.half - at(PROF, r2.fy)) / at(PROF, r2.fy), 2)) / rows2.length) * 100).toFixed(1)}%)`);
  console.log(' leg gap    drawn  target');
  let ge = 0, gn = 0;
  for (const r of m.rows) {
    if (r.fy < 0.72) continue;
    const want = at(TARGETG, r.fy), got = r.gap === null ? 0 : r.gap;
    const err = (got - want) / Math.max(0.02, want);
    ge += err * err; gn++;
    console.log(`  ${r.fy.toFixed(2)}   ${got.toFixed(3)}  ${want.toFixed(3)}  ${(err * 100).toFixed(1).padStart(6)}%${Math.abs(err) > 0.25 ? ' <<<' : ''}`);
  }
  console.log(`  leg gap RMS = ${(Math.sqrt(ge / gn) * 100).toFixed(1)}%`);
  ws.close();
} finally {
  chrome.kill('SIGTERM');
  await sleep(400);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {}
}
