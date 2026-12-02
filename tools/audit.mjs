/* tools/audit.mjs — a runtime invariant audit, not a screenshot pass.

   The fork's own suite asks "does this feature do what I designed". This one
   asks the weaker, nastier question: over a long autoplay, does the state ever
   leave the set of states that are supposed to be possible? Those are the bugs
   a player reports as "the game did something weird" and that no feature test
   names: a life lost twice, arses counted dead twice, a NaN creeping into a
   position, an array that only grows, a timer that goes negative, a shot that
   leaves the screen and is never removed.

   Method: load the built file in #demo (the autopilot plays for real), then run
   the checks after every animation frame for a few minutes of play, restarting
   the game a few times so the reset path is audited too. Every violation is
   reported with the frame, the state, and the values involved.

   Run: node tools/audit.mjs [file] [seconds]
*/
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';

const root = path.resolve(import.meta.dirname, '..');
const PAGE = path.resolve(process.argv[2] || path.join(root, 'assinvaders.html'));
const SECONDS = Math.min(parseInt(process.argv[3] || '120', 10), 600);

const chromeBin = process.env.CHROME ||
  ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'].find((c) => fs.existsSync(c));
if (!chromeBin) { console.error('no chromium found'); process.exit(2); }

const profile = fs.mkdtempSync('/tmp/audit-profile-');
/* a fixed debug port means a leftover browser from an earlier run answers,
   and the audit quietly audits that instead */
const PORT = 8200 + (process.pid % 700);
const chrome = spawn(chromeBin, ['--headless=new', '--no-sandbox', '--disable-gpu',
  `--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`, '--window-size=1400,820',
  'about:blank'], { stdio: ['ignore', 'pipe', 'pipe'] });
chrome.stderr.on('data', () => {});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, nextId = 1;
const pending = new Map();
let consoleErrors = [];

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function ev(expr) {
  const r = await send('Runtime.evaluate', { expression: `(async function(){ ${expr} })()`,
    returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}

const open = async () => {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); break; }
    } catch (e) {}
    await sleep(250);
  }
  if (!ws) throw new Error('no devtools page');
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); d.error ? p.reject(new Error(d.error.message)) : p.resolve(d.result); return; }
    if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(d.params.type)) {
      consoleErrors.push(d.params.args.map((a) => a.value ?? a.description ?? a.type).join(' '));
    }
    if (d.method === 'Runtime.exceptionThrown') consoleErrors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
  };
  await send('Runtime.enable');
  await send('Log.enable').catch(() => {});
};

try {
  await open();
  await send('Page.enable');
  await send('Page.navigate', { url: 'file://' + PAGE + '#demo' });
  await sleep(400);
  /* never audit the wrong page: confirm the URL the tab is actually on */
  const where = await ev('return location.href;').catch(() => 'no page');
  if (!String(where).endsWith('#demo') || !String(where).endsWith(path.basename(PAGE) + '#demo')) {
    console.log('NOTE  the tab is on ' + where + ', not the page asked for');
  }
  /* the boot is not a fixed nap: wait until the game has actually published
     its hooks, and say what we found if it never does */
  for (let w = 0; w < 30; w++) {
    // ev() wraps its argument in a function body, so the expression needs a
    // leading `return` or its value is dropped and this probe never sees it.
    const ready = await ev('return (function(){ return typeof ASS + ":" + (ASS && ASS.G && ASS.G.state); })()').catch((e) => 'ERR ' + e.message);
    if (w < 3 || w % 10 === 0) console.log('  boot wait ' + w + ': ' + ready);
    if (/^object:/.test(ready)) { await sleep(1200); break; }
    if (w === 29) console.log('  page errors: ' + JSON.stringify(consoleErrors.slice(0, 4)));
    await sleep(400);
  }

  const summary = await ev(`
    var G = ASS.G, seen = { frames: 0, ticks: 0 }, bad = {}, samples = {};
    function fail(name, detail) {
      bad[name] = (bad[name] || 0) + 1;
      if (!samples[name]) samples[name] = 'frame ' + seen.frames + ' state=' + G.state + ' ' + detail;
    }
    function fin(x) { return typeof x === 'number' && isFinite(x); }
    var STATES = { title: 1, ready: 1, playing: 1, paused: 1, dying: 1, waveclear: 1, gameover: 1, quit: 1 };
    var CAPS = { shots: 12, bombs: 12, parts: 400, words: 60, splats: 200 };
    var prev = { lives: G.lives, wave: G.wave, score: G.score, kills: G.shotsKilled, alive: G.alive, state: G.state };

    function check() {
      seen.frames++;
      if (!STATES[G.state]) fail('state: impossible', G.state);
      if (!fin(G.px) || G.px < -50 || G.px > ASS.W + 50) fail('px: out of bounds or NaN', 'px=' + G.px);
      /* G.lives is the readout, not a hint: it is exactly the number of toilets
         the HUD draws, it never leaves [0, MAX_LIVES], it is never 0 in a state
         you can play in, and the run may only end with it at 0 — which is the
         one-line statement of "one death costs one life, poop or rush".
         (The old audit let lives reach -1 and let a rush end the run at any
         count; both were the bug, and the comments here called them design.) */
      if (G.lives > ASS.MAX_LIVES) fail('lives: above the cap', 'lives=' + G.lives);
      if (G.lives < 0) fail('lives: below zero', 'lives=' + G.lives);
      if (G.lives === 0 && G.state !== 'dying' && G.state !== 'gameover')
        fail('lives: zero lives in a playable state', 'lives=0 state=' + G.state + ' why=' + G.deathWhy);
      if (G.state === 'gameover' && G.lives !== 0)
        fail('gameover: the run ended with lives left', 'lives=' + G.lives + ' why=' + G.deathWhy);
      if (!seen.reset) {
        if (G.score < prev.score) fail('score: went backwards', prev.score + ' -> ' + G.score);
        if (G.wave < prev.wave) fail('wave: went backwards', prev.wave + ' -> ' + G.wave);
      }
      seen.reset = 0;
      if (G.score === prev.score && G.shotsKilled > prev.kills) fail('kills: rose with no score', prev.kills + ' -> ' + G.shotsKilled);
      /* G.alive must be the number of live invaders, exactly, every frame */
      var live = 0, invBad = 0, hpBad = 0, below = 0;
      for (var i = 0; i < G.inv.length; i++) {
        var o = G.inv[i];
        if (o.alive) live++;
        if (!fin(o.x) || !fin(o.y)) invBad++;
        if (o.alive && (o.hp < 1 || o.hp > o.maxHp)) hpBad++;   /* a dead arse keeps hp 0, that is not a violation */
        if (o.alive && o.y + (o.h || 102) > ASS.INVADE_Y + 24) below++;
      }
      if (live !== G.alive) fail('alive: counter disagrees', 'counted ' + live + ' vs G.alive ' + G.alive);
      if (invBad) fail('inv: NaN position', invBad + ' invaders');
      if (hpBad) fail('inv: hp outside [1, maxHp]', hpBad + ' invaders hp=' + G.inv.map(function (o) { return o.hp; }).join(','));
      if (below > 0 && G.state === 'playing') fail('inv: below the danger line while playing', below + ' of ' + live);
      /* entity records */
      for (var b = 0; b < G.bombs.length; b++) {
        var bo = G.bombs[b];
        if (!fin(bo.x) || !fin(bo.y) || !fin(bo.vy)) fail('bomb: NaN', JSON.stringify(bo));
        if (bo.y > ASS.GROUND + 40) fail('bomb: below ground, never removed', 'y=' + bo.y);
      }
      for (var s = 0; s < G.shots.length; s++) {
        var sh = G.shots[s];
        if (!fin(sh.x) || !fin(sh.y) || !fin(sh.vy)) fail('shot: NaN', JSON.stringify(sh));
        if (sh.y < -60) fail('shot: off the top, never removed', 'y=' + Math.round(sh.y));
        if (sh.y > ASS.PLAYER_Y) fail('shot: below the thrower', 'y=' + Math.round(sh.y));
      }
      for (var p = 0; p < G.parts.length; p++) {
        var pa = G.parts[p];
        if (!fin(pa.x) || !fin(pa.y) || !fin(pa.vy)) fail('part: NaN', JSON.stringify(pa));
        if (Math.abs(pa.vy) > 4000) fail('part: runaway velocity', 'vy=' + Math.round(pa.vy));
      }
      for (var u = 0; u < G.umb.length; u++) {
        var um = G.umb[u];
        if (!fin(um.gone) || um.gone < 0 || um.gone > 1) fail('umbrella: gone out of [0,1]', 'gone=' + um.gone);
        if (um.total < ASS.umbTotal(um)) fail('umbrella: total below the live cells', um.total + ' < ' + ASS.umbTotal(um));
        if (!(um.canopyTop <= um.canopyBot)) fail('umbrella: canopy band inverted', um.canopyTop + ' > ' + um.canopyBot);
        if (um.canopyTop > ASS.PLAYER_Y - ASS.FIG_H) fail('umbrella: canopy below the head again', um.canopyTop + ' > ' + (ASS.PLAYER_Y - ASS.FIG_H));
      }
      /* timers must not go negative or sit above their ceiling */
      var T = { timer: G.timer, throwT: G.throwT, comboT: G.comboT, shake: G.shake, stink: G.stink,
                stepT: G.stepT, deathProg: G.deathProg, invasionT: G.invasionT };
      for (var k in T) if (T[k] !== undefined && (!fin(T[k]) || T[k] < -0.001)) {
        fail('timer: negative or NaN in ' + k, Object.keys(T).map(function (j) { return j + '=' + (typeof T[j] === 'number' ? T[j].toFixed(4) : T[j]); }).join(' '));
      }
      /* arrays must drain: nothing in the game is meant to grow forever */
      for (var c in CAPS) if (G[c] && G[c].length > CAPS[c]) fail('growth: ' + c + ' over cap', c + '=' + G[c].length);
      /* one death must cost exactly one life */
      if (G.lives < prev.lives - 1) fail('lives: lost more than one at a time', prev.lives + ' -> ' + G.lives);
      if (prev.state !== 'waveclear' && G.state === 'waveclear' && G.wave !== prev.wave + 1 && G.wave !== prev.wave) {
        fail('wave: clear without advancing', prev.wave + ' -> ' + G.wave);
      }
      prev = { lives: G.lives, wave: G.wave, score: G.score, kills: G.shotsKilled, alive: G.alive, state: G.state };
    }

    /* Drive the sim ourselves rather than hanging off requestAnimationFrame: in
       headless the loop runs at an unknown rate, and newGame() deliberately
       leaves G.state alone (the harness has always had to set it), so a restart
       without a state leaves the game parked wherever it was. */
    var restarts = 0, LIMIT = ${SECONDS} * 60;
    seen.boot = G.state + ' lives=' + G.lives + ' tick=' + G.tick;
    for (var it = 0; it < LIMIT; it++) {
      seen.states = seen.states || {};
      seen.states[G.state] = (seen.states[G.state] || 0) + 1;
      if (G.state === 'playing') ASS.autopilot();
      ASS.simulate(1 / 60);
      try { check(); } catch (e) { fail('audit: threw', e.message); }
      seen.reset = 1;
      if (G.state === 'gameover') { restarts++; ASS.newGame(); G.state = 'ready'; }
      if (G.state === 'playing') seen.playing = (seen.playing || 0) + 1;
    }
    return JSON.stringify({ frames: seen.frames, boot: seen.boot, states: seen.states, playFrames: seen.playing || 0, restarts: restarts, bad: bad, samples: samples,
      score: G.score, wave: G.wave, lives: G.lives, state: G.state,
      kills: G.shotsKilled, shots: G.shots.length, bombs: G.bombs.length,
      parts: G.parts.length, splats: G.splats.length, words: G.words.length,
      deaths: G.deaths }, null, 1);
  `);
  const out = JSON.parse(summary);
  console.log('audit  ' + path.relative(root, PAGE) + '  #demo  ' + out.frames + ' frames (' + out.playFrames + ' of them playing), ' + out.restarts + ' restarts');
  console.log('boot   ' + JSON.stringify(out.boot) + '  states ' + JSON.stringify(out.states));
  console.log('run    score=' + out.score + ' wave=' + out.wave + ' lives=' + out.lives + ' state=' + out.state +
    ' kills=' + out.kills + ' deaths=' + JSON.stringify(out.deaths));
  const keys = Object.keys(out.bad);
  if (!keys.length) console.log('clean  no invariant broken');
  for (const k of keys.sort((a, b) => out.bad[b] - out.bad[a])) {
    console.log('BROKEN ' + k + '  x' + out.bad[k] + '   first: ' + out.samples[k]);
  }
  console.log('console ' + (consoleErrors.length ? consoleErrors.length + ' errors: ' + consoleErrors.slice(0, 4).join(' | ') : 'clean'));
  process.exit(keys.length ? 1 : 0);
} finally {
  chrome.kill('SIGTERM');
  await sleep(400);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {}
}
