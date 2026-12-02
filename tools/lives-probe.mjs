#!/usr/bin/env node
/* Read the LIFE economy out of the shipped page.

   `G.lives` is supposed to be a readout: the number of deaths still available to
   you, and exactly the number of toilets the HUD draws. That is only worth
   believing if you can see it move. This prints three things from a real
   autoplayed run — every change of `G.lives` with the state it happened in, the
   icon count actually painted in the LIVES row at each value, and what a rush
   costs now that it no longer spends the whole run.

     node tools/lives-probe.mjs [path-to-assinvaders.html]
*/
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = process.argv[2] || process.env.PAGE || path.join(ROOT, 'assinvaders.html');
if (!fs.existsSync(PAGE)) { console.error('no such file: ' + PAGE + '\n  build it with: node tools/bundle.py (python3)'); process.exit(2); }
const PORT = 8179;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'livesprobe-'));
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

  const res = JSON.parse(await ev(`(function () {
    SFX2.setMuted(true); SFX.setMuted(true);
    ASS.seedRng(0xBEEF); ASS.newGame();
    var G = ASS.G, c = ASS.ctx(), out = { events: [], err: null };

    /* 1. a real run: every change of lives, with the state it happened in */
    G.state = 'ready'; G.timer = 0.2;
    var clears = 0, frames = 0;
    try {
      for (; frames < 60 * 400 && G.state !== 'gameover'; frames++) {
        if (G.state === 'ready') G.timer = Math.min(G.timer, 0.2);
        if (G.state === 'playing') ASS.autopilot();
        var b = { lives: G.lives, wave: G.wave, state: G.state };
        ASS.simulate(1 / 60);
        if (G.state === 'waveclear' && b.state !== 'waveclear') clears++;
        if (G.lives !== b.lives) out.events.push('wave' + b.wave + '  ' + b.lives + ' -> ' + G.lives +
          '  ' + b.state + ' -> ' + G.state + '  why=' + (G.deathWhy || 'clear'));
      }
    } catch (e) { out.err = String(e && e.message || e); }
    out.run = { frames: frames, wave: G.wave, clears: clears, state: G.state, lives: G.lives,
                deaths: { poop: G.deaths.poop, rush: G.deaths.rush },   /* copy: G.deaths is zeroed by the newGame below */
                LIFE_START: ASS.LIFE_START, MAX_LIVES: ASS.MAX_LIVES };

    /* 2. the row itself: draw the HUD at every lives value and count the toilets */
    ASS.newGame(); G.state = 'playing'; G.shake = 0; G.stink = 0;
    out.hud = [];
    for (var n = 0; n <= ASS.MAX_LIVES; n++) {
      G.lives = n; ASS.render(c);
      var x0 = 300, w = 190, y0 = 26, h = 30, D = ASS.DPR;
      var d = c.getImageData(x0 * D, y0 * D, w * D, h * D).data, groups = 0, run = 0;
      for (var x = 0; x < w * D; x++) {
        var lit = 0;
        for (var y = 0; y < h * D; y++) {
          var i = (y * w * D + x) * 4;
          if (d[i] + d[i + 1] + d[i + 2] > 260) lit++;      /* light ink on the dark plate */
        }
        if (lit) run = 1; else if (run) { groups++; run = 0; }
      }
      if (run) groups++;
      out.hud.push(n + ' lives -> ' + groups + ' icons');
    }

    /* 3. what a rush costs now */
    function rushWith(lives) {
      ASS.newGame(); G.lives = lives; G.state = 'playing'; G.timer = 0; G.noMarch = true;
      G.invaded = true;
      ASS.simulate(1 / 60);
      var f = 0; while (f++ < 400 && G.state === 'dying') ASS.simulate(1 / 60);
      var bottom = 0, live = 0;
      for (var i = 0; i < G.inv.length; i++)
        if (G.inv[i].alive) { live++; bottom = Math.max(bottom, ASS.extentOf(G.inv[i]).bottom); }
      /* read the answer BEFORE newGame: G.lives is a live field, not a snapshot */
      var answer = lives + ' -> ' + G.lives + ', state ' + G.state + ', ' + live + ' arses back to y=' +
                   Math.round(bottom) + ' (line ' + ASS.INVADE_Y + ')';
      G.noMarch = false; ASS.newGame();
      return answer;
    }
    out.rush = { three: rushWith(3), last: rushWith(1) };
    return JSON.stringify(out, null, 1);
  })()`));

  console.log('run    ' + JSON.stringify(res.run));
  console.log('trace  ' + res.events.length + ' changes of G.lives:');
  for (const e of res.events) console.log('       ' + e);
  console.log('hud    ' + res.hud.join(', '));
  console.log('rush   3 lives: ' + res.rush.three);
  console.log('rush   1 life : ' + res.rush.last);
  if (res.err) console.log('ERR    ' + res.err);
} finally {
  chrome.kill('SIGTERM');
  await sleep(400);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {}
}
