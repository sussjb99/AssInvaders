/* =====================================================================
   ASS INVADERS — SFX2: real recordings (game build)
   GPL-3.0-only — SPDX: GPL-3.0-only, full text in LICENSE.txt
   Copyright (C) 2026 sussjb99 — absolutely no warranty; see LICENSE.txt
   (The nine recordings below stay CC0 and are not re-licensed by GPL-3.)
   ---------------------------------------------------------------------
   Nine fart/raspberry recordings from freesound.org, all Creative
   Commons 0 (no attribution required; see assets/sfx/manifest.json for
   the id, author, page and sample rate of each). They are trimmed to
   their loudest window, normalised and resampled (16 kHz for the
   rumbly ones, 22 kHz for the wet/squeaky ones).

   One recording is never played the same way twice: playbackRate, start
   offset, filter cutoff and level are randomised per shot, so nine
   files give an endless supply of different farts.

   Two things this game build adds over the prototype (proto/sfx2.js):

   1. DELIVERY. The WAVs ride inside the single-file HTML as base64 in
      window.SFX_EMBED, so they work from file:// (someone opening the file directly,
      and anyone who downloads the HTML) as well as over http://. Fetch
      is only the fallback for a page served with the folder next to it.
   2. SPACE. Every fart knows where it happened: `pan` puts it in the
      stereo field and `near` (0..1, 1 = point blank) drops the level
      and rolls off the top with distance. A rip from the back row is
      heard from the back row.

   Falls back to the synthesised SFX (src/sfx.js) when nothing decoded.
   ===================================================================== */
(function (global) {
  'use strict';

  var FILES = ['fart_pop', 'fart_short', 'fart_mid', 'fart_long', 'fart_big',
               'fart_wet', 'fart_squeak', 'fart_double', 'raspberry'];
  var ac = null, master = null, comp = null, makeup = null, bufs = {}, ready = false, muted = false;
  var BASE = 'assets/sfx/';
  /* eleven voices is where a room full of arses stops sounding like a room and
     starts sounding like one long buzz, so the bus drops the twelfth */
  var MAX_VOICES = 11, voices = 0;

  function ctx() {
    if (ac) return ac;
    try {
      var AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return null;
      ac = new AC();
      /* one bus for everything: a kill and the march cue and a wave fanfare all
         compete for the same air, and a compressor with a fast attack is what
         keeps a mass rip from simply clipping into mush */
      master = ac.createGain(); master.gain.value = 0.9;
      comp = ac.createDynamicsCompressor();
      comp.threshold.value = -16; comp.knee.value = 8; comp.ratio.value = 5;
      comp.attack.value = 0.004; comp.release.value = 0.16;
      makeup = ac.createGain(); makeup.gain.value = 1.28;
      master.connect(comp); comp.connect(makeup); makeup.connect(ac.destination);
    } catch (e) { ac = null; }
    return ac;
  }
  function resume() { try { var a = ctx(); if (a && a.state === 'suspended') a.resume(); } catch (e) {} }

  function decode(a, buf) {
    return new Promise(function (res) { a.decodeAudioData(buf, res, function () { res(null); }); });
  }

  /* base64 -> ArrayBuffer, for the bytes embedded in the page */
  function b64ToBuf(b64) {
    try {
      var bin = global.atob ? global.atob(b64) : null;
      if (!bin) return null;
      var u = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      return u.buffer;
    } catch (e) { return null; }
  }

  function load(base) {
    if (base) BASE = base;
    var a = ctx(); if (!a) return Promise.resolve(false);
    var emb = global.SFX_EMBED || {};
    var jobs = FILES.map(function (n) {
      var p = emb[n]
        ? Promise.resolve(b64ToBuf(emb[n]))
        : fetch(BASE + n + '.wav').then(function (r) {
            if (!r.ok) throw new Error(r.status);
            return r.arrayBuffer();
          }).catch(function () { return null; });
      return p.then(function (b) { return b ? decode(a, b) : null; })
               .then(function (b) { if (b) bufs[n] = b; });
    });
    return Promise.all(jobs).then(function () {
      ready = Object.keys(bufs).length > 0; return ready;
    }).catch(function () { ready = false; return false; });
  }

  /* Distance model: far away means quieter and duller, never just quieter —
     that is what makes a stage full of arses sound like a stage, not like a
     stack of identical samples. */
  function nearGain(near) { return 0.30 + 0.70 * near; }
  function nearCutoff(near) { return 2000 + 6200 * near; }
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  /* play one sample with a fresh character every time */
  function play(name, o) {
    var a = ctx();
    o = o || {};
    if (!a || muted || !bufs[name] || voices >= MAX_VOICES) return false;
    var b = bufs[name], t0 = a.currentTime + (o.at || 0);
    var src = a.createBufferSource(); src.buffer = b;
    var rate = (o.rate || 1) * (0.84 + Math.random() * 0.42);
    src.playbackRate.value = rate;
    var len = Math.max(0, b.duration - 0.02);
    var off = o.offset === undefined ? Math.random() * Math.min(0.12, len * 0.25) : o.offset;

    var near = o.near === undefined ? 1 : Math.max(0, Math.min(1, o.near));
    var lp = a.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.value = (o.cutoff || nearCutoff(near)) * (0.75 + Math.random() * 0.6);
    lp.Q.value = 0.7;
    var hp = a.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 42;
    var g = a.createGain();
    var vol = (o.vol === undefined ? 0.85 : o.vol) * (0.7 + Math.random() * 0.3) * nearGain(near);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    g.gain.setValueAtTime(vol, t0 + b.duration / rate - 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + b.duration / rate + 0.02);

    src.connect(lp); lp.connect(hp); hp.connect(g);
    if (o.pan && a.createStereoPanner) {
      var p = a.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, o.pan));
      g.connect(p); p.connect(master);
    } else {
      g.connect(master);
    }
    voices++;
    src.onended = function () { voices = Math.max(0, voices - 1); };
    /* an offset past the end of a short buffer spent one of the eleven voice
       slots on silence, so that hit was simply mute */
    if (off > b.duration - 0.02) off = 0;   /* the buffer is b, not buf: a bad name here mutes the whole synth */
    src.start(t0, off);
    return true;
  }

  var PICK = {
    pop: ['fart_pop', 'fart_short'],
    small: ['fart_short', 'fart_pop', 'fart_mid'],
    mid: ['fart_mid', 'fart_double', 'fart_wet'],
    big: ['fart_big', 'fart_long', 'fart_double'],
    wet: ['fart_wet', 'fart_double'],
    squeak: ['fart_squeak', 'fart_wet']
  };
  function pick(list, o) {
    var n = list[(Math.random() * list.length) | 0];
    return play(n, o);
  }

  var out = {
    load: load, resume: resume,
    ready: function () { return ready; },
    files: function () { return Object.keys(bufs); },
    setMuted: function (m) { muted = m; },
    isMuted: function () { return muted; },
    /* the family used by the game; all of them take { pan, near, at } */
    pop: function (o) { return pick(PICK.pop,     { vol: 0.55, cutoff: 6500, at: o && o.at, pan: o && o.pan, near: o && o.near }); },
    small: function (o) { return pick(PICK.small, { vol: 0.70, cutoff: 5600, at: o && o.at, pan: o && o.pan, near: o && o.near }); },
    mid: function (o) { return pick(PICK.mid,     { vol: 0.85, cutoff: 4800, at: o && o.at, pan: o && o.pan, near: o && o.near }); },
    big: function (o) { return pick(PICK.big,     { vol: 1.00, cutoff: 3400, rate: 0.90, at: o && o.at, pan: o && o.pan, near: o && o.near }); },
    wet: function (o) { return pick(PICK.wet,     { vol: 0.90, cutoff: 7200, rate: 1.05 + Math.random() * 0.35, at: o && o.at, pan: o && o.pan, near: o && o.near }); },
    squeak: function (o) { return pick(PICK.squeak, { vol: 0.75, cutoff: 8200, rate: 1.10, at: o && o.at, pan: o && o.pan, near: o && o.near }); },
    raspberry: function (o) { return play('raspberry', { vol: 0.8, pan: o && o.pan, near: o && o.near }); },
    squelch: function (o) { return play('fart_wet', { vol: 0.7, rate: 1.7 + Math.random() * 0.6, offset: Math.random() * 0.3, cutoff: 8000, pan: o && o.pan, near: o && o.near }); },
    /* the whole formation lets one go: eight samples staggered over a big one,
       each placed where the arse that made it actually stands */
    group: function (spots) {
      for (var i = 0; i < 8; i++) {
        (function (k) {
          var s = spots && spots[k % spots.length];
          setTimeout(function () {
            pick(PICK.mid.concat(PICK.big), { vol: 0.55, cutoff: 4000, pan: s && s.pan, near: s && s.near });
          }, k * (50 + Math.random() * 120));
        })(i);
      }
      setTimeout(function () { out.big(spots && spots[0]); }, 260);
    },
    /* the march: the formation's heartbeat is real lips, not an oscillator —
       pitched low and slow while the whole rank is still there, climbing as it thins */
    march: function (beat, tight, pan) {
      if (!ctx() || muted || !bufs.fart_pop) return false;
      var note = [1.24, 1.10, 0.96, 0.84][((beat | 0) & 3)] * (1 + 0.22 * clamp01(tight || 0));
      return play('fart_pop', { vol: 0.40, rate: note, cutoff: 4300,
                                offset: Math.random() * 0.2, pan: pan, near: 0.85 });
    },
    /* clearing a wave: the ranks flee up the scale. There is no water in the
       sample palette, so the game layers its synth flush underneath this. */
    fanfare: function (spots) {
      if (!ctx() || muted || !ready) return false;
      var run = [['fart_short', 1.15], ['fart_mid', 1.28], ['fart_long', 1.38], ['fart_double', 1.48]];
      for (var i = 0; i < run.length; i++) {
        var s = (spots && spots[i % spots.length]) || {};
        play(run[i][0], { vol: 0.58 + i * 0.08, rate: run[i][1], cutoff: 5200, at: i * 0.13,
                          pan: s.pan, near: s.near === undefined ? 1 : s.near });
      }
      play('fart_big', { vol: 1.0, rate: 1.05, cutoff: 3400, at: 0.56,
                         pan: spots && spots[0] && spots[0].pan });
      return true;
    },
    /* BIG BERHA coming apart: six recordings staggered against the context clock,
       from a slowed 1.7 s boom to a flutter tail. The voice budget is spent at the
       moment of scheduling, not of hearing, so this cue alone takes six of the
       eleven slots - which is why the shape is six layers and not twelve. The
       rates are below 1 to thicken the low end; the last one is above 1 so the
       debris reads as small and far away. */
    kaboom: function (o) {
      if (!ctx() || muted || !ready) return false;
      o = o || {};
      var near = o.near === undefined ? 1 : o.near, pan = o.pan || 0, any = false;
      var L = [
        ['fart_long',   0.00, 0.52, 1.00, 1500],
        ['fart_big',    0.06, 0.66, 0.92, 1900],
        ['fart_wet',    0.17, 0.80, 0.80, 2400],
        ['fart_double', 0.31, 0.90, 0.70, 3000],
        ['raspberry',   0.52, 0.72, 0.72, 2600],
        ['fart_squeak', 0.76, 1.20, 0.42, 4200]
      ];
      for (var i = 0; i < L.length; i++) {
        if (play(L[i][0], { at: L[i][1], rate: L[i][2], vol: L[i][3], cutoff: L[i][4],
                            pan: pan * (1 - i * 0.12), near: near })) any = true;
      }
      return any;
    },
    /* diagnostics for the harness */
    context: function () { return ctx(); },
    sink: function () { ctx(); return master; },     /* the synth module joins here */
    voices: function () { return voices; },
    maxVoices: function () { return MAX_VOICES; },
    bus: function () {
      return comp ? { comp: true, threshold: comp.threshold.value, ratio: comp.ratio.value,
                      attack: comp.attack.value, release: comp.release.value,
                      makeup: makeup.gain.value } : null;
    },
    /* raw access for the harness */
    play: play
  };
  global.SFX2 = out;
})(typeof window !== 'undefined' ? window : globalThis);
