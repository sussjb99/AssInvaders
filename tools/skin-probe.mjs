#!/usr/bin/env node
/* Read the skin shader's own numbers back out of the built page.

   `SKIN.SPEC` decides what a body looks like - the ambient term and the three
   skin tones - and a claim about a body is only worth as much as the spec the
   running page is actually holding. So render one body with the shader, take
   its canvas apart pixel by pixel, and print the tone split and the dominant
   colours next to the spec that produced them.

     node tools/skin-probe.mjs [kind]        (default: gum)

   The output is JSON: canvas size, opaque pixel count, how many pixels fall in
   the dark / middle / lit bands, the six most common colour buckets, and SPEC's
   `amb` with `skin.lo` / `skin.mid` / `skin.hi`. PAGE=… probes another build.
*/
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = process.env.PAGE || path.join(ROOT, 'assinvaders.html');
const KIND = process.argv[2] || 'gum';
const PORT = 8172;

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
    var k = '${KIND}', S = SKIN.SPEC[k];
    /* re-derive the same fields the renderer uses, by probing a sprite's own
       cache through the public stats + a synthetic sweep */
    var s = SKIN.render(k, 0);
    var W = s.cv.width, H = s.cv.height, d = s.cv.getContext('2d').getImageData(0, 0, W, H).data;
    var hist = {}, dark = 0, lit = 0, mid = 0, tot = 0;
    for (var i = 0; i < W * H; i++) {
      if (d[i*4+3] < 40) continue;
      tot++;
      var lum = 0.299*d[i*4] + 0.587*d[i*4+1] + 0.114*d[i*4+2];
      if (lum < 70) dark++; else if (lum < 160) mid++; else lit++;
      var bkey = (d[i*4] >> 5) + '/' + (d[i*4+1] >> 5) + '/' + (d[i*4+2] >> 5);
      hist[bkey] = (hist[bkey] || 0) + 1;
    }
    var top = Object.keys(hist).map(function (key) { return [key, hist[key]]; })
      .sort(function (a, b) { return b[1] - a[1]; }).slice(0, 6);
    return { W: W, H: H, tot: tot, dark: dark, mid: mid, lit: lit, top: top,
             amb: S.amb, lo: S.skin.lo, mid3: S.skin.mid, hi: S.skin.hi };
  })()`);
  console.log(JSON.stringify(out, null, 1));
} finally {
  chrome.kill('SIGTERM');
  await sleep(400);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {}
}
