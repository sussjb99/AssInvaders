#!/usr/bin/env node
/* Capture the pictures the README shows.

   A landing page needs to show the game, and a screenshot taken by hand drifts:
   the board moves, the bar changes, and six months later the picture shows a
   version nobody can rebuild. So this boots the built page the way the suite does
   and clips the capture to the canvas itself, which keeps the browser chrome and
   the button bar out of the picture.

     node tools/landing-shots.mjs            # docs/img/{title.png,play.gif,boom.png}

   - title.png  the title screen, as a fresh load shows it
   - play.gif   the autopilot playing, five frames about half a second apart,
                assembled with ImageMagick when `convert` is installed (the
                frames themselves go to dist/, which is gitignored)
   - boom.png   BIG BERHA mid-disintegration, from #boom, which loops the blast

   Nothing here trusts the output: every PNG is measured with a pixel census
   (skin, dark, gold, blue families) so a black frame or a blank board fails the
   run instead of shipping a dead picture.
*/
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PAGE = process.env.PAGE || path.join(ROOT, 'assinvaders.html');
const OUT = path.join(ROOT, 'docs', 'img');
const FRAMES = path.join(ROOT, 'dist', 'landing-frames');
const CHROME = ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome']
  .find((c) => existsSync(c)) || process.env.CHROMIUM;
if (!CHROME) { console.error('no chromium found (set CHROMIUM=)'); process.exit(2); }
if (!existsSync(PAGE)) { console.error('no built page at ' + PAGE + ' - run npm run build first'); process.exit(2); }
mkdirSync(OUT, { recursive: true });
mkdirSync(FRAMES, { recursive: true });
for (const f of readdirSync(FRAMES)) rmSync(path.join(FRAMES, f), { force: true });

const PORT = 8300 + (process.pid % 300);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function shoot(url, jobs) {
  const profile = mkdtempSync(path.join(os.tmpdir(), 'landing-'));
  const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu',
    `--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`, '--window-size=1440,900', 'about:blank'],
    { stdio: ['ignore', 'pipe', 'pipe'] });
  chrome.stderr.on('data', () => {});
  let ws, nextId = 1; const pending = new Map();
  const send = (m, p = {}) => new Promise((res, rej) => {
    const id = nextId++; pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method: m, params: p }));
  });
  const ev = async (e) => {
    const r = await send('Runtime.evaluate', { expression: e, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  try {
    for (let i = 0; i < 40 && !ws; i++) {
      try {
        const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
        const t = l.find((x) => x.type === 'page'); if (t) ws = new WebSocket(t.webSocketDebuggerUrl);
      } catch (e) { await sleep(250); }
    }
    await new Promise((r) => { ws.onopen = r; });
    ws.onmessage = (m) => {
      const j = JSON.parse(m.data); if (j.method) return;
      const p = pending.get(j.id); if (p) { pending.delete(j.id); j.error ? p.rej(new Error(j.error.message)) : p.res(j.result); }
    };
    await send('Runtime.enable'); await send('Page.enable');
    await send('Page.navigate', { url });
    for (let i = 0; i < 30; i++) {
      if (String(await ev('typeof ASS').catch(() => '')) === 'object') break;
      await sleep(300);
    }
    /* the canvas, in CSS pixels, including the page's own scaling of the board */
    const box = JSON.parse(await ev(`JSON.stringify((function () {
      var b = ASS.cv.getBoundingClientRect();
      return { x: Math.round(b.x), y: Math.round(window.scrollY + b.y),
               width: Math.round(b.width), height: Math.round(b.height) };
    })())`));
    if (box.width < 200) throw new Error('the board is too small to photograph: ' + JSON.stringify(box));
    for (const job of jobs) {
      if (job.wait) await sleep(job.wait);
      const r = await send('Page.captureScreenshot', { format: 'png', clip: { ...box, scale: 1 } });
      const dest = typeof job.file === 'function' ? job.file() : job.file;
      writeFileSync(dest, Buffer.from(r.data, 'base64'));
      console.log('captured ' + path.relative(ROOT, dest) + '  ' + box.width + 'x' + box.height + ' board px');
    }
  } finally {
    try { ws && ws.close(); } catch (e) {}
    chrome.kill('SIGKILL');
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 120 }); } catch (e) {}
  }
}

/* the census that says the picture is the game rather than a black frame.
   tools/png-map.mjs already reads a PNG into numbers without image input, so
   reuse it: it prints each colour family as a percentage of the canvas. Measured
   off the shots the suite already takes - title K 0.6 / O 0.4, play K 4.9 /
   O 8.2, boom K 2.2 / O 5.8, and none of them ever more than ~75 % black
   outline - so a frame that misses the board, or lands before the first paint,
   fails here instead of shipping a dead picture. */
function census(file) {
  const out = spawnSync('node', [path.join(ROOT, 'tools', 'png-map.mjs'), file, '16'], { encoding: 'utf8' }).stdout || '';
  const line = /colour families: (.*)/.exec(out);
  const fam = {};
  if (line) for (const m of line[1].matchAll(/(\S)\s+([\d.]+)%/g)) fam[m[1]] = parseFloat(m[2]);
  return { skin: fam.K === undefined ? -1 : fam.K, flesh: fam.O === undefined ? -1 : fam.O,
           ink: fam['#'] === undefined ? -1 : fam['#'], bytes: statSync(file).size };
}

function expect(label, c, minSkin, minFlesh) {
  const bad = c.skin < minSkin || c.flesh < minFlesh || c.ink > 95 || c.bytes < 20000;
  console.log(`  ${label}: skin ${c.skin}% flesh ${c.flesh}% ink ${c.ink}% ${Math.round(c.bytes / 1024)} KB${bad ? '   <-- looks wrong' : ''}`);
  if (bad) process.exitCode = 1;
}

/* Ship the stills as lossless WebP and the animation as a GIF.
   The captures come off a 1440-px window at 1214x683, 330-470 KB as PNG. Measured
   on the blast frame: PNG 391 KB, lossless WebP 311 KB with `compare -metric RMSE`
   reporting **0** - same pixels, 20 % lighter; lossy WebP q90 gets to 43 KB but
   moves the image by RMSE 0.021, and JPEG q90 by 0.012, which lands on the skin
   gradients and the outlines the shading work went into. So the stills shrink
   without losing a pixel. The animation stays a GIF because every renderer on
   GitHub shows one, and the frames are cut to 800 px to keep the page cheap. */
const CONVERT = existsSync('/usr/bin/convert') ? '/usr/bin/convert' : null;
function convertTo(src, dest, extra) {
  if (!CONVERT) { console.log('  no ImageMagick: ' + path.basename(dest) + ' not produced'); process.exitCode = 1; return; }
  const r = spawnSync(CONVERT, [src, ...extra, dest], { encoding: 'utf8' });
  if (r.status !== 0) { console.error('  convert failed for ' + dest + ': ' + (r.stderr || '').trim()); process.exitCode = 1; return; }
  console.log(`  wrote ${path.relative(ROOT, dest)}  ${Math.round(statSync(dest).size / 1024)} KB`);
}

(async () => {
  /* the PNG captures stay in dist/ (gitignored); docs/img holds what the README
     references, so a reader clones 800 KB of pictures and nothing else */
  await shoot('file://' + PAGE, [{ file: path.join(FRAMES, 'title.png'), wait: 900 }]);
  expect('title', census(path.join(FRAMES, 'title.png')), 0.3, 0.2);
  convertTo(path.join(FRAMES, 'title.png'), path.join(OUT, 'title.webp'),
    ['-resize', '900x', '-strip', '-define', 'webp:lossless=true']);

  let n = 0;
  await shoot('file://' + PAGE + '#demo', [
    { wait: 1500, file: () => path.join(FRAMES, `play-${String(++n).padStart(2, '0')}.png`) },
    { wait: 520, file: () => path.join(FRAMES, `play-${String(++n).padStart(2, '0')}.png`) },
    { wait: 520, file: () => path.join(FRAMES, `play-${String(++n).padStart(2, '0')}.png`) },
    { wait: 520, file: () => path.join(FRAMES, `play-${String(++n).padStart(2, '0')}.png`) },
    { wait: 520, file: () => path.join(FRAMES, `play-${String(++n).padStart(2, '0')}.png`) },
  ]);
  const frames = readdirSync(FRAMES).filter((f) => f.startsWith('play-')).sort();
  for (const f of frames) expect(f, census(path.join(FRAMES, f)), 2.0, 3.0);
  if (frames.length < 3) { console.error('too few play frames captured'); process.exit(1); }

  const gif = path.join(OUT, 'play.gif');
  convertTo(path.join(FRAMES, frames[0]), gif,
    ['-delay', '18', '-loop', '0', ...frames.slice(1).map((f) => path.join(FRAMES, f)),
     '-resize', '800x']);
  const g = existsSync(gif) ? statSync(gif).size : 0;
  console.log(`  ${path.relative(ROOT, gif)}: ${Math.round(g / 1024)} KB from ${frames.length} frames`);
  if (g > 1.5 * 1024 * 1024) { console.log('   <-- over 1.5 MB: cut the -resize width'); process.exitCode = 1; }

  await shoot('file://' + PAGE + '#boom', [{ file: path.join(FRAMES, 'boom.png'), wait: 1400 }]);
  expect('boom', census(path.join(FRAMES, 'boom.png')), 1.2, 3.0);
  convertTo(path.join(FRAMES, 'boom.png'), path.join(OUT, 'boom.webp'),
    ['-resize', '900x', '-strip', '-define', 'webp:lossless=true']);

  /* the animation is only an animation if the frames differ: the family census
     above samples each frame, and identical percentages would mean the board
     never moved between captures */
  const mix = frames.map((f) => { const c = census(path.join(FRAMES, f)); return `${c.skin}/${c.flesh}/${c.ink}`; });
  const distinct = new Set(mix).size;
  console.log(`  frame mix distinct: ${distinct}/${frames.length}  ${mix.join('  ')}`);
  if (distinct < 3) { console.log('   <-- the frames are the same frame: the GIF is not playing anything'); process.exitCode = 1; }

  console.log(process.exitCode ? '\none or more captures look wrong - not committed blind' : '\ndocs/img updated');
})();
