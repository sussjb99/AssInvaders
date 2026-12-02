#!/usr/bin/env node
/* Look at a PNG without eyes: decode it and read the pixels back.

   This model has no image input, so an example someone drops into shots/ has
   to be discussed by measuring it: colour families, where the black outlines
   are, where the eyes and mouth sit, how far the arms reach. Pure Node - zlib
   and manual PNG unfiltering, no browser, no dependencies.

     node tools/png-map.mjs [path] [step]
*/
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

const file = process.argv[2];
if (!file) { console.error('usage: node tools/png-map.mjs <png> [step]'); process.exit(2); }
const step = Number(process.argv[3] || 0) || 0;
const buf = readFileSync(file);
if (buf.slice(0, 8).toString('hex') !== '89504e470d0a1a0a') { console.error('not a PNG'); process.exit(2); }

let p = 8, w = 0, h = 0, bitDepth = 0, colorType = 0;
const idat = [];
while (p < buf.length) {
  const len = buf.readUInt32BE(p);
  const type = buf.slice(p + 4, p + 8).toString('ascii');
  const data = buf.slice(p + 8, p + 8 + len);
  if (type === 'IHDR') {
    w = data.readUInt32BE(0); h = data.readUInt32BE(4);
    bitDepth = data[8]; colorType = data[9];
    if (data[12] !== 0) { console.error('interlaced PNGs are not supported'); process.exit(2); }
  } else if (type === 'IDAT') idat.push(data);
  else if (type === 'IEND') break;
  p += 12 + len;
}
if (bitDepth !== 8) { console.error('only 8-bit PNGs are handled, got ' + bitDepth); process.exit(2); }
const ch = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 0 ? 1 : colorType === 4 ? 2 : 0;
if (!ch) { console.error('unsupported colour type ' + colorType); process.exit(2); }

const raw = inflateSync(Buffer.concat(idat));
const stride = w * ch;
const px = Buffer.alloc(h * stride);
const paeth = (a, b, c) => {
  const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};
for (let y = 0, o = 0; y < h; y++, o += stride + 1) {
  const f = raw[o];
  for (let x = 0; x < stride; x++) {
    const cur = raw[o + 1 + x];
    const a = x >= ch ? px[y * stride + x - ch] : 0;
    const b = y > 0 ? px[(y - 1) * stride + x] : 0;
    const c = (x >= ch && y > 0) ? px[(y - 1) * stride + x - ch] : 0;
    let v;
    if (f === 0) v = cur;
    else if (f === 1) v = cur + a;
    else if (f === 2) v = cur + b;
    else if (f === 3) v = cur + ((a + b) >> 1);
    else v = cur + paeth(a, b, c);
    px[y * stride + x] = v & 255;
  }
}

function fam(x, y) {
  const i = y * stride + x * ch;
  const r = px[i], g = px[i + 1], b = px[i + 2], a = ch === 4 ? px[i + 3] : 255;
  if (a < 24) return '.';
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  if (mx > 232 && mn > 214) return 'W';
  if (mx < 70 && mn < 60) return '#';
  if (r > 190 && g < 120 && b < 120) return 'R';
  if (r > 150 && g > 90 && g < 180 && b < 90) return 'O';
  if (b > r && b > 140 && g > 110) return 'B';
  if (g > r && g > b && g > 110) return 'G';
  if (r > 190 && g > 170 && b < 130) return 'Y';
  if (r > 140 && g > 90 && b > 90 && g < r) return 'K';
  if (mx - mn < 26) return 'x';
  return '?';
}

const hist = {};
let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, ink = 0;
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
  const k = fam(x, y);
  hist[k] = (hist[k] || 0) + 1;
  if (k === '#') ink++;
  if (k !== '.') { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
}
const s = step || Math.max(1, Math.round(w / 66));
const rows = [];
for (let y = 0; y < h; y += s) {
  let line = '';
  for (let x = 0; x < w; x += s) line += fam(x, y);
  rows.push(String(y).padStart(3) + ' |' + line + '|');
}
const total = w * h;
const hs = Object.keys(hist).sort((a, b) => hist[b] - hist[a])
  .map((k) => k + ' ' + (100 * hist[k] / total).toFixed(1) + '%');

/* outline density by row and by column: where the drawing has its structure.
   Eyes and a mouth are small bands of near-black surrounded by pale pixels, so
   the row profile usually shows them as narrow peaks in the upper half. */
const rowInk = [], colInk = [];
for (let y = 0; y < h; y += s) {
  let n = 0;
  for (let x = 0; x < w; x++) if (fam(x, y) === '#') n++;
  rowInk.push(n);
}
for (let x = 0; x < w; x += s) {
  let n = 0;
  for (let y = 0; y < h; y++) if (fam(x, y) === '#') n++;
  colInk.push(n);
}
function spark(v) {
  const m = Math.max(1, ...v);
  return v.map((n) => ' .:-=+*#%@'[Math.min(9, Math.round(9 * n / m))]).join('');
}

console.log(file + '  ' + w + 'x' + h + '  colour type ' + colorType + ' (channels ' + ch + ')');
console.log('opaque bounding box x ' + x0 + '-' + x1 + ' y ' + y0 + '-' + y1 +
  '  (' + (x1 - x0 + 1) + 'x' + (y1 - y0 + 1) + ', aspect ' + ((x1 - x0 + 1) / (y1 - y0 + 1)).toFixed(2) + ')');
console.log('colour families: ' + hs.join('  '));
console.log('outline pixels: ' + ink + ' (' + (100 * ink / total).toFixed(1) + '% of the canvas)');
console.log('legend . transparent  W white  # black outline  R red  O orange  B blue  G green  Y yellow  K pink/skin  x grey  ? other');
console.log(rows.join(String.fromCharCode(10)));
console.log('ink per row (top to bottom): ' + spark(rowInk));
console.log('ink per column (left to right): ' + spark(colInk));
