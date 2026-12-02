/* audio-probe.mjs — why does this build make the sounds it makes?
   -----------------------------------------------------------------------
   The game has two sound sources, and the symptom that sends people here is
   always one of them going quiet:

     S1 (src/sfx.js)   synthesised cues - the plunger, the flush, UI blips.
                       Built from oscillators and noise, needs nothing on disk.
     S2 (src/sfx2.js)  the nine CC0 recordings - the farts, the march, the
                       squelch. Loaded from window.SFX_EMBED (the shipped file)
                       or fetched from assets/sfx/ (the dev build).

   fartSfx() in game.js picks between them with exactly one test: if the sample
   bank is not ready, the synth carries the fart. So "no fart noises but other
   sounds are fine" means the bank *thinks* it is ready while the individual
   samples are not playing - muted, missing by name, a decode that failed, or a
   voice budget that never frees. Each of those looks identical from the sofa and
   reads completely differently from the page, which is what this prints.

     node tools/audio-probe.mjs                    dev.html and assinvaders.html
     node tools/audio-probe.mjs <page> [more...]   any build or a served URL

   It asks the page, in order: is the game muted (G.muted, SFX2/SFX isMuted); is
   the bank ready and which files actually landed; what state is the AudioContext
   in (a context suspended by the autoplay policy is silent without looking
   silent); what a fart call actually returns; and whether the voices that call
   created ever finish, which is how you tell a live context from a stalled one.
   It then fires one **trusted** click through the DevTools input domain - a real
   user activation, which is what unlocks audio in a browser - and asks again.
*/
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARG = process.argv.slice(2);
const PAGES = (ARG.length ? ARG : ['dev.html', 'assinvaders.html']).map((p) => {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(p)) return p;
  const abs = path.isAbsolute(p) ? p : path.join(ROOT, p);
  if (!existsSync(abs)) { console.error('no such page: ' + abs); process.exit(2); }
  return 'file://' + abs;
});

const chromeBin = process.env.CHROME ||
  ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome']
    .find((c) => existsSync(c));
if (!chromeBin) { console.error('no chromium found (set CHROME=/path)'); process.exit(2); }

const profile = mkdtempSync('/tmp/audio-probe-');
const PORT = 8600 + (process.pid % 300);
const chrome = spawn(chromeBin, ['--headless=new', '--no-sandbox', '--disable-gpu',
  `--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`, '--window-size=1400,820',
  'about:blank'], { stdio: ['ignore', 'pipe', 'pipe'] });
chrome.stderr.on('data', () => {});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, nextId = 1;
const pending = new Map();
const logLines = [];
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error(method + ' timed out')); } }, 30000).unref();
  });
}
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('eval threw: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
};

/* Remember every AudioContext the page creates, so its state can be read later.
   A context the autoplay policy has parked in "suspended" is silent while the
   game is still cheerfully scheduling sounds into it, so this is the one fact
   that cannot be guessed from what you can hear. */
const CAPTURE = `(function () {
  window.__ctxs = [];
  var Real = window.AudioContext || window.webkitAudioContext;
  function Wrapped() { var c = new Real(...arguments); window.__ctxs.push(c); return c; }
  Wrapped.prototype = Real.prototype;
  window.AudioContext = window.webkitAudioContext = Wrapped;
  return typeof Real;
})()`;

const STATE = `(function () {
  function n(f) { try { return f(); } catch (e) { return 'threw: ' + e.message; } }
  return {
    ctxs: (window.__ctxs || []).map(function (c) { return c.state; }),
    gameMuted: n(function () { return ASS.G.muted; }),
    s2muted: n(function () { return SFX2.isMuted(); }),
    s1muted: n(function () { return SFX.isMuted(); }),
    ready: n(function () { return SFX2.ready(); }),
    files: n(function () { return SFX2.files().sort(); }),
    voices: n(function () { return SFX2.voices(); }),
    max: n(function () { return SFX2.maxVoices(); }),
    assetMode: n(function () { return ASSETS.mode(); }),
    label: n(function () { var e = document.getElementById('audio-state'); return e && e.textContent; }),
    gameBooted: n(function () { return typeof ASS === 'object'; }),
    umbCells: n(function () {
      if (!ASS || !ASS.G.umb || !ASS.G.umb.length) return 'no umbrellas';
      var u = ASS.G.umb[0], live = 0;
      for (var i = 0; i < u.cells.length; i++) live += u.cells[i];
      return live + '/' + u.cells.length;
    }),
    sfxAsked: n(function () { return ASSETS.asked().filter(function (k) { return k.indexOf('sfx') === 0; }).length; }),
    /* what a fart actually returns: false means the call was refused, and the
       reason is one of muted / no context / that name missing / voice cap */
    fartBig: n(function () { return SFX2.big({ pan: 0, near: 1 }); }),
    fartSmall: n(function () { return SFX2.small({ pan: 0, near: 1 }); }),
    march: n(function () { return SFX2.march(1, 0.5, 0); }),
    squelch: n(function () { return SFX2.squelch({ pan: 0, near: 1 }); }),
    /* and the game's own dispatcher, which is the code path the player takes */
    dispatch: n(function () { return String(typeof fartSfx === 'function' ? 'inline' : 'module scope'); }),
    synthFart: n(function () { return SFX.fart({ base: 60, dur: 0.5 }); })
  };
})()`;

/* voices must fall back to 0 once the samples end. In a context that is not
   running they never do - the calls all "succeed" and nothing is audible, which
   is the signature of an autoplay block rather than a missing file. */
const VOICE_DECAY = `new Promise(function (done) {
  var seen = [];
  var t = setInterval(function () {
    seen.push(typeof SFX2 === 'object' ? SFX2.voices() : -1);
    if (seen.length > 14) { clearInterval(t); done(seen); }
  }, 100);
})`;

/* A browser parks a fresh AudioContext in "suspended" until the visitor's first
   gesture. Anything the game schedules into that context is scheduled against a
   clock that is not moving - so the voice counter goes up and the "I finished"
   callback never arrives. SFX2 stops adding voices at its cap, so a budget
   filled while the context was asleep stays full when it wakes, and every
   sample - all nine farts among them - is silently refused afterwards while
   the synthesised cues, which have no such budget, carry on as if nothing
   happened. That is exactly the asymmetry people report as "no fart noises",
   so the probe counts what the budget looks like before and after a gesture. */
const FLOOD = `(function (n) {
  var ok = 0;
  for (var i = 0; i < n; i++) if (SFX2.small({ pan: 0, near: 1 })) ok++;
  return { accepted: ok, voicesAfter: SFX2.voices(), max: SFX2.maxVoices() };
})`;

/* The bank arrives on a promise, so wait for it to settle before reading it: a
   slow server otherwise looks exactly like a broken build. Polling ready()
   rather than calling load() again matters - load() re-fetches and re-decodes
   all nine, which is not what a measurement should be doing. */
const WAIT_BANK = `new Promise(function (done) {
  var t = 0;
  var iv = setInterval(function () {
    if (SFX2.ready() || ++t > 30) { clearInterval(iv); done({ ready: SFX2.ready(), waited: t * 200 }); }
  }, 200);
})`;

async function probe(page) {
  console.log('\n' + '='.repeat(72));
  console.log(page);
  console.log('='.repeat(72));
  await send('Page.addScriptToEvaluateOnNewDocument', { source: CAPTURE });
  await send('Page.navigate', { url: page });
  for (let i = 0; i < 24; i++) {
    const up = await ev('(function(){ return typeof ASS + "/" + (typeof SFX2 && !!SFX2.files); })()').catch(() => 'no');
    if (/^object\/true$/.test(up)) break;
    await sleep(400);
    if (i === 23) console.log('  note: the game object never appeared - ' + up +
      '; boot() may be waiting on something the page cannot get');
  }
  const ua = await ev('(function(){ return navigator.userAgent; })()');
  console.log('browser   ' + ua.replace(/Headless[^)]*/,'').trim());
  const settle = await ev(WAIT_BANK);
  console.log(`bank settled    ready=${settle.ready} after ${settle.waited} ms of waiting`);
  const before = await ev(STATE);
  const report = (tag, s) => {
    console.log(`\n${tag}`);
    console.log(`  audio contexts   ${(s.ctxs || []).join(', ') || 'none created yet'}`);
    console.log(`  mute             game=${s.gameMuted}  samples=${s.s2muted}  synth=${s.s1muted}`);
    console.log(`  sample bank      ready=${s.ready}  files=${(s.files || []).length}: ${(s.files || []).join(' ')}`);
    console.log(`  asset loader     mode=${s.assetMode}  sfx keys asked=${s.sfxAsked}`);
    console.log(`  game booted      ${s.gameBooted}   umbrella cover cells ${s.umbCells}`);
    console.log(`  what the bar says   "${s.label}"`);
    console.log(`  voices           ${s.voices} of ${s.max}`);
    console.log(`  a fart call      big=${s.fartBig} small=${s.fartSmall} march=${s.march} squelch=${s.squelch}  (synth fart=${s.synthFart})`);
  };
  report('as booted (no user gesture yet)', before);
  const flooded = await ev(FLOOD + '(40)');
  console.log(`  40 sample calls accepted   ${flooded.accepted}  (budget now ${flooded.voicesAfter} of ${flooded.max})`);
  const decay = await ev(VOICE_DECAY);
  console.log(`  voices over 1.4 s after those calls   ${decay.join(' ')}`);
  const refused = await ev(FLOOD + '(40)');
  console.log(`  40 more sample calls accepted   ${refused.accepted}  <- 0 means the budget is full and every sample is now refused`);

  /* a trusted click, which is the only thing a browser accepts as activation */
  const vp = await ev('(function(){ var r = document.getElementById("stage").getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()');
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: vp[0], y: vp[1], button: 'left', buttons: 1, clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: vp[0], y: vp[1], button: 'left', buttons: 0, clickCount: 1 });
  await sleep(1200);
  report('after one real click through the input domain', await ev(STATE));
  const decay2 = await ev(VOICE_DECAY);
  console.log(`  voices over 1.4 s after those calls   ${decay2.join(' ')}`);

  const net = logLines.filter((l) => /sfx|\.wav/.test(l));
  console.log(`\n  network/console lines mentioning the samples: ${net.length}`);
  net.slice(0, 12).forEach((l) => console.log('    ' + l));
}

try {
  /* chromium needs a moment before its debugging port answers; a single fetch
     here loses that race and reports a broken probe on a perfectly good run */
  for (let i = 0; i < 40 && !ws; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) ws = new WebSocket(page.webSocketDebuggerUrl);
    } catch (e) { await sleep(250); }
  }
  if (!ws) throw new Error('no debuggable page');
  await new Promise((r) => { ws.onopen = r; });
  ws.onmessage = (m) => {
    const j = JSON.parse(m.data);
    if (j.method === 'Log.entryAdded') {
      const e = j.params.entry;
      logLines.push(`${e.level} ${e.source || ''} ${e.text || ''} ${e.url || ''}`.trim());
      return;
    }
    if (j.method) return;
    const p = pending.get(j.id); if (!p) return;
    pending.delete(j.id);
    if (j.error) p.reject(new Error(j.error.message)); else p.resolve(j.result);
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Log.enable');
  for (const p of PAGES) await probe(p);
} catch (e) {
  console.error('probe failed: ' + e.message);
  process.exitCode = 1;
} finally {
  try { ws && ws.close(); } catch (e) {}
  chrome.kill('SIGKILL');
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 120 }); } catch (e) {}
}
