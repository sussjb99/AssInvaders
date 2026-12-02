/* arse-mask.mjs — look at a sprite without eyes.
   usage: node tools/arse-mask.mjs [kind]     (default: every kind)

   Prints an ASCII map of each arse sprite (alpha for shape, luminance for
   shading) plus the measurements that decide whether it reads as a buttock:

     fill      silhouette area / bounding box
     widest    where the body is widest, as a fraction of height  (a buttock
               is widest across the hip/upper cheek, around 0.30-0.50)
     flare     how much wider the lower-outer corner is than the mid line
     legGap    transparent px at the bottom centre (0 means one blob)
     cleft     how far up the centre column is creased (dark or open)
     fold      dark px along the under-cheek line, per side (the gluteal fold)
     balance   left/right silhouette areas, should be near 1.0

   B = skin-lit, b = mid, . = shadow, # = crease (occluded), space = empty.
*/
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import path from 'node:path';

const PORT = 8167;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// named so the profile can be deleted when the run ends
const maskProfile = mkdtempSync(path.join(tmpdir(), 'assinv-mask-'));
const dropProfile = () => { try { rmSync(maskProfile, { recursive: true, force: true, maxRetries: 5 }); } catch (e) { /* gone */ } };
const chrome = spawn(process.env.CHROMIUM || 'chromium', ['--headless=new', '--no-sandbox', '--disable-gpu',
  `--user-data-dir=${maskProfile}`, '--window-size=900,700',
  `--remote-debugging-port=${PORT}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
chrome.stderr.on('data', () => {});

let url;
for (let i = 0; i < 100 && !url; i++) {
  try {
    const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    const p = l.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    if (p) url = p.webSocketDebuggerUrl;
  } catch (e) {}
  await sleep(150);
}
if (!url) { console.error('no debuggable page'); chrome.kill(); dropProfile(); process.exit(1); }
process.on('exit', dropProfile);

const ws = new WebSocket(url);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('ws failed')); });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); }
};
const send = (method, params) => new Promise((res, rej) => {
  const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params }));
});
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
await send('Runtime.enable'); await send('Page.enable');
const page = process.env.PAGE || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assinvaders.html');
await send('Page.navigate', { url: 'file://' + path.resolve(page) });
await sleep(2200);

const kinds = process.argv[2] ? [process.argv[2]] : ['peach', 'gum', 'ruddy', 'trucker', 'boss'];
for (const kind of kinds) {
  for (const frame of [0, 1]) {
    const out = await ev(`(function () {
      var s = SKIN.render('${kind}', ${frame}), W = s.cv.width, H = s.cv.height, SS = SKIN.SS;
      var d = s.cv.getContext('2d').getImageData(0, 0, W, H).data;
      var lum = function (x, y) { var i = (y * W + x) * 4; return d[i+3] < 40 ? -1 : 0.299*d[i] + 0.587*d[i+1] + 0.114*d[i+2]; };

      /* ASCII map: 74 columns across the sprite */
      var COLS = 74, rows = Math.round(COLS * H / W / 1.9);
      var map = [];
      for (var ry = 0; ry < rows; ry++) {
        var line = '';
        for (var rx = 0; rx < COLS; rx++) {
          var x = Math.min(W - 1, Math.floor((rx + 0.5) * W / COLS));
          var y = Math.min(H - 1, Math.floor((ry + 0.5) * H / rows));
          var v = lum(x, y);
          line += v < 0 ? ' ' : (v < 70 ? '#' : v < 128 ? '.' : v < 185 ? 'b' : 'B');
        }
        map.push(line);
      }

      /* silhouette per row */
      var runs = [], fill = 0, left = 0, right = 0;
      for (var y2 = 0; y2 < H; y2++) {
        var n = 0, l = -1, r = -1;
        for (var x2 = 0; x2 < W; x2++) {
          if (lum(x2, y2) >= 0) { n++; if (l < 0) l = x2; r = x2; }
        }
        runs.push({ n: n, l: l, r: r });
        fill += n;
      }
      for (var y3 = 0; y3 < H; y3++) { for (var x3 = 0; x3 < W/2; x3++) if (lum(x3, y3) >= 0) left++; else right = right; }
      for (var y4 = 0; y4 < H; y4++) for (var x4 = Math.floor(W/2); x4 < W; x4++) if (lum(x4, y4) >= 0) right++;

      var widestRow = 0, widest = 0;
      for (var k = 0; k < Math.floor(H * 0.7); k++) if (runs[k].n > widest) { widest = runs[k].n; widestRow = k; }

      /* the gap between the legs, measured 8% up from the bottom */
      var gy = Math.floor(H * 0.92), mid = Math.floor(W / 2), gap = 0;
      for (var g = 0; g < W; g++) { var cx = mid - g; if (cx < 0 || lum(cx, gy) >= 0) break; gap++; }
      for (var g2 = 1; g2 < W; g2++) { var cx2 = mid + g2; if (cx2 >= W || lum(cx2, gy) >= 0) break; gap++; }

      /* how far up the centre column is creased (dark or open) */
      var deep = 0;
      for (var y5 = H - 1; y5 >= 0; y5--) {
        var v5 = lum(mid, y5);
        if (v5 < 0 || v5 < 96) deep++; else break;
      }

      /* the gluteal fold: the darkest run along the under-cheek band */
      var foldPx = 0, band0 = Math.floor(H * 0.58), band1 = Math.floor(H * 0.76);
      for (var by = band0; by < band1; by++) {
        var rowMin = 255, rowMax = 0;
        for (var bx = 0; bx < W; bx++) { var bv = lum(bx, by); if (bv >= 0) { rowMin = Math.min(rowMin, bv); rowMax = Math.max(rowMax, bv); } }
        if (rowMax > 0) for (var bx2 = 0; bx2 < W; bx2++) { var bv2 = lum(bx2, by); if (bv2 >= 0 && bv2 < rowMin + (rowMax - rowMin) * 0.25) foldPx++; }
      }

      return { map: map.join('\\n'),
        fill: +(fill / (W * H)).toFixed(3),
        widestAt: +(widestRow / H).toFixed(2),
        legGap: Math.round(gap / SS),
        cleftRise: +(deep / H).toFixed(2),
        foldPx: foldPx,
        balance: +(left / Math.max(1, right)).toFixed(3),
        box: s.w + 'x' + s.h };
    })()`);
    console.log(`\n=== ${kind} frame ${frame} ===  box ${out.box}  fill=${out.fill}  widestAt=${out.widestAt}  legGap=${out.legGap}px  cleftRise=${out.cleftRise}  fold=${out.foldPx}  lr=${out.balance}`);
    console.log(out.map);
  }
}
ws.close(); chrome.kill();
dropProfile();
process.exit(0);
