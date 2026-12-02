/* =====================================================================
   ASS INVADERS — SFX (prototype)
   GPL-3.0-only — SPDX: GPL-3.0-only, full text in LICENSE.txt
   Copyright (C) 2026 sussjb99 — absolutely no warranty; see LICENSE.txt
   ---------------------------------------------------------------------
   Everything is synthesised at runtime with the Web Audio API: no sound
   files. The fart is built from a low sawtooth "buzz" pushed through a
   bandpass whose cutoff is wobbled by a second oscillator, plus a
   distorted noise layer and a sub blast — randomised per shot so no two
   farts are alike.
   ===================================================================== */
(function (global) {
  'use strict';

  var ac = null, master = null, muted = false;
  var ext = null, sink = null;

  function ctx() {
    if (muted) return null;
    /* attach() may have handed us the sample player's context and bus. One
       context, one compressor: two contexts would mean two compressors ducking
       independently and a mass rip summing raw at the device instead of being
       mixed. The synthesised layers then sit *inside* the same bus. */
    if (ext) {
      if (!master) { master = ext.createGain(); master.gain.value = 0.85; master.connect(sink); }
      return ext;
    }
    if (ac) return ac;
    try {
      var AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return null;
      ac = new AC();
      master = ac.createGain();
      master.gain.value = 0.85;
      var comp = ac.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 6;
      master.connect(comp); comp.connect(ac.destination);
    } catch (e) { ac = null; }
    return ac;
  }
  function resume() { try { var a = ctx(); if (a && a.state === 'suspended') a.resume(); } catch (e) {} }

  var curveCache = null;
  function drive(amount) {
    if (!curveCache) {
      curveCache = new Float32Array(1024);
      for (var i = 0; i < 1024; i++) {
        var x = i / 1023 * 2 - 1;
        curveCache[i] = Math.tanh(x * 4) * 0.8;
      }
    }
    var ws = ac.createWaveShaper();
    ws.curve = curveCache; ws.oversample = '2x';
    return ws;
  }

  var noiseCache = {};
  function noise(dur) {
    var key = Math.round(dur * 100);
    if (noiseCache[key]) return noiseCache[key];
    var n = Math.max(1, Math.floor(ac.sampleRate * dur));
    var buf = ac.createBuffer(1, n, ac.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    noiseCache[key] = buf;
    return buf;
  }
  function nz(dur, vol, t0) {
    var s = ac.createBufferSource();
    s.buffer = noise(dur + 0.05);
    s.playbackRate.value = 0.8 + Math.random() * 0.4;
    var g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(g); g.connect(master);
    s.start(t0); s.stop(t0 + dur + 0.02);
    return { src: s, gain: g };
  }

  /* ------------------------------------------------------------ farts */
  /* o: {dur, base, ripple, cutoff, q, vol, size} */
  function fart(o) {
    var a = ctx(); if (!a) return;
    o = o || {};
    var t0 = a.currentTime + 0.002;
    var dur = o.dur || (0.26 + Math.random() * 0.42);
    var base = o.base || (62 + Math.random() * 78);
    var rip = o.ripple || (8 + Math.random() * 15);
    var cut = o.cutoff || (190 + Math.random() * 260);
    var vol = (o.vol === undefined ? 0.42 : o.vol);

    /* the buzz */
    var osc = a.createOscillator(); osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(base, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(26, base * 0.55), t0 + dur);
    var wob = a.createOscillator(); wob.type = 'triangle';
    wob.frequency.value = rip * 0.45;
    var wobG = a.createGain(); wobG.gain.value = base * 0.22;
    wob.connect(wobG); wobG.connect(osc.frequency);

    /* wet resonant body, cutoff rippling */
    var bp = a.createBiquadFilter(); bp.type = 'bandpass';
    bp.Q.value = o.q || 8;
    bp.frequency.setValueAtTime(cut, t0);
    var fl = a.createOscillator(); fl.type = 'sawtooth';
    fl.frequency.value = rip;
    var flG = a.createGain(); flG.gain.value = cut * 0.8;
    fl.connect(flG); flG.connect(bp.frequency);

    /* sputtering envelope */
    var g = a.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.018);
    var t = 0.04;
    while (t < dur) {
      g.gain.setValueAtTime(vol * (0.22 + Math.random() * 0.78), t0 + t);
      t += 0.028 + Math.random() * 0.06;
    }
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    osc.connect(drive()); bp.connect(g); g.connect(master);

    /* air / hiss */
    var n = a.createBufferSource(); n.buffer = noise(dur + 0.05);
    var lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100;
    var ng = a.createGain();
    ng.gain.setValueAtTime(0.0001, t0);
    ng.gain.exponentialRampToValueAtTime(vol * 0.4, t0 + 0.03);
    ng.gain.exponentialRampToValueAtTime(0.0001, t0 + dur * 0.9);
    n.connect(lp); lp.connect(ng); ng.connect(master);

    /* sub blast */
    var sub = a.createOscillator(); sub.type = 'sine';
    sub.frequency.setValueAtTime(base * 0.9, t0);
    sub.frequency.exponentialRampToValueAtTime(26, t0 + dur);
    var sg = a.createGain();
    sg.gain.setValueAtTime(0.0001, t0);
    sg.gain.exponentialRampToValueAtTime(vol * 0.55, t0 + 0.02);
    sg.gain.exponentialRampToValueAtTime(0.0001, t0 + dur * 0.8);
    sub.connect(sg); sg.connect(master);

    [osc, wob, fl, sub].forEach(function (x) { x.start(t0); x.stop(t0 + dur + 0.03); });
    n.start(t0); n.stop(t0 + dur + 0.03);
  }
  function fartSmall() { fart({ dur: 0.16 + Math.random() * 0.12, base: 120 + Math.random() * 60, cutoff: 420, vol: 0.3, q: 11 }); }
  function fartBig()   { fart({ dur: 0.7 + Math.random() * 0.4, base: 44 + Math.random() * 20, cutoff: 150, q: 5, vol: 0.55, ripple: 6 }); }
  function groupFart() {
    for (var i = 0; i < 7; i++) {
      (function (k) {
        setTimeout(function () { fart({ dur: 0.35 + Math.random() * 0.5, base: 50 + Math.random() * 70, vol: 0.3 }); }, k * (40 + Math.random() * 90));
      })(i);
    }
    setTimeout(fartBig, 200);
  }

  /* raspberry: pitch ~170 Hz chopped by a 24-32 Hz amplitude LFO */
  function raspberry(dur) {
    var a = ctx(); if (!a) return;
    dur = dur || 0.55;
    var t0 = a.currentTime + 0.002;
    var osc = a.createOscillator(); osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(150 + Math.random() * 60, t0);
    osc.frequency.exponentialRampToValueAtTime(70, t0 + dur);
    var chop = a.createOscillator(); chop.type = 'square';
    chop.frequency.value = 22 + Math.random() * 12;
    var lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 950; lp.Q.value = 3;
    var g = a.createGain(); g.gain.value = 0.22;
    var out = a.createGain();
    out.gain.setValueAtTime(0.45, t0);
    out.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(lp); lp.connect(g); g.connect(out); out.connect(master);
    chop.connect(g.gain);            /* audio-rate gating = the "brrrp" */
    osc.start(t0); osc.stop(t0 + dur);
    chop.start(t0); chop.stop(t0 + dur);
  }

  /* wet squelch when a plunger claims a cheek */
  function squelch() {
    var a = ctx(); if (!a) return;
    var t0 = a.currentTime + 0.002;
    var n = a.createBufferSource(); n.buffer = noise(0.35);
    var bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 6;
    bp.frequency.setValueAtTime(320, t0);
    bp.frequency.exponentialRampToValueAtTime(2400, t0 + 0.09);
    bp.frequency.exponentialRampToValueAtTime(260, t0 + 0.3);
    var g = a.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.32, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3);
    n.connect(bp); bp.connect(g); g.connect(master);
    n.start(t0); n.stop(t0 + 0.32);
    var o = a.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(520, t0);
    o.frequency.exponentialRampToValueAtTime(90, t0 + 0.22);
    var og = a.createGain();
    og.gain.setValueAtTime(0.0001, t0);
    og.gain.exponentialRampToValueAtTime(0.22, t0 + 0.02);
    og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.24);
    o.connect(og); og.connect(master);
    o.start(t0); o.stop(t0 + 0.26);
  }

  /* rubbery plunger THWOCK */
  function thwock() {
    var a = ctx(); if (!a) return;
    var t0 = a.currentTime + 0.002;
    var o = a.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(520, t0);
    o.frequency.exponentialRampToValueAtTime(80, t0 + 0.1);
    var g = a.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.5, t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.13);
    o.connect(drive()); g.connect(master);
    o.start(t0); o.stop(t0 + 0.15);
    nz(0.03, 0.16, t0);
  }

  /* wet plunger pull-up: suction pop breaking seal + rushing water/air gurgle */
  function plungerUp(intensity) {
    var a = ctx(); if (!a) return;
    var k = (intensity === undefined ? 1.0 : intensity) * (0.85 + Math.random() * 0.35);
    var t0 = a.currentTime + 0.002;
    var dur = 0.22;

    var n = a.createBufferSource(); n.buffer = noise(dur + 0.05);
    var bp = a.createBiquadFilter(); bp.type = 'bandpass';
    bp.Q.value = 5.5;
    bp.frequency.setValueAtTime(240, t0);
    bp.frequency.exponentialRampToValueAtTime(1150, t0 + dur * 0.75);
    bp.frequency.exponentialRampToValueAtTime(420, t0 + dur);

    var lfo = a.createOscillator(); lfo.type = 'sine';
    lfo.frequency.value = 28;
    var lfoG = a.createGain(); lfoG.gain.value = 180 * k;
    lfo.connect(lfoG); lfoG.connect(bp.frequency);

    var wg = a.createGain();
    wg.gain.setValueAtTime(0.0001, t0);
    wg.gain.linearRampToValueAtTime(Math.min(0.85, 0.55 * k), t0 + 0.03);
    wg.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    n.connect(bp); bp.connect(wg); wg.connect(master);

    var pop = a.createOscillator(); pop.type = 'triangle';
    pop.frequency.setValueAtTime(150, t0);
    pop.frequency.exponentialRampToValueAtTime(420, t0 + 0.06);
    pop.frequency.exponentialRampToValueAtTime(95, t0 + 0.16);

    var pg = a.createGain();
    pg.gain.setValueAtTime(0.0001, t0);
    pg.gain.linearRampToValueAtTime(Math.min(0.75, 0.35 * k), t0 + 0.015);
    pg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.17);

    pop.connect(pg); pg.connect(master);

    lfo.start(t0); lfo.stop(t0 + dur + 0.02);
    n.start(t0); n.stop(t0 + dur + 0.02);
    pop.start(t0); pop.stop(t0 + 0.18);
  }

  /* paper "fwip" for the TP stream */
  function fwip() {
    var a = ctx(); if (!a) return;
    var t0 = a.currentTime + 0.002;
    var n = a.createBufferSource(); n.buffer = noise(0.18);
    var bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 2;
    bp.frequency.setValueAtTime(2600, t0);
    bp.frequency.exponentialRampToValueAtTime(1200, t0 + 0.16);
    var g = a.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.16, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.17);
    n.connect(bp); bp.connect(g); g.connect(master);
    n.start(t0); n.stop(t0 + 0.2);
    var o = a.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(1100, t0);
    o.frequency.exponentialRampToValueAtTime(1900, t0 + 0.1);
    var og = a.createGain();
    og.gain.setValueAtTime(0.0001, t0);
    og.gain.exponentialRampToValueAtTime(0.05, t0 + 0.01);
    og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.11);
    o.connect(og); og.connect(master);
    o.start(t0); o.stop(t0 + 0.12);
  }

  /* toilet flush = wave clear */
  function flush() {
    var a = ctx(); if (!a) return;
    var t0 = a.currentTime + 0.002, dur = 1.1;
    var n = a.createBufferSource(); n.buffer = noise(dur);
    var bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(400, t0);
    bp.frequency.exponentialRampToValueAtTime(2200, t0 + 0.18);
    bp.frequency.exponentialRampToValueAtTime(320, t0 + dur);
    var g = a.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.34, t0 + 0.06);
    g.gain.setValueAtTime(0.34, t0 + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    n.connect(bp); bp.connect(g); g.connect(master);
    n.start(t0); n.stop(t0 + dur + 0.02);
    var o = a.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(700, t0);
    o.frequency.exponentialRampToValueAtTime(120, t0 + dur * 0.85);
    var og = a.createGain();
    og.gain.setValueAtTime(0.0001, t0);
    og.gain.exponentialRampToValueAtTime(0.12, t0 + 0.08);
    og.gain.exponentialRampToValueAtTime(0.0001, t0 + dur * 0.9);
    o.connect(og); og.connect(master);
    o.start(t0); o.stop(t0 + dur);
  }

  /* sad trombone: wah-wah-wah-WAAAH */
  function trombone() {
    var a = ctx(); if (!a) return;
    var notes = [[392, 0.26, 0.0], [370, 0.2, 0.26], [349, 0.22, 0.46], [233, 0.9, 0.68]];
    notes.forEach(function (n, i) {
      var t0 = a.currentTime + 0.02 + n[2];
      var dur = n[1];
      var o = a.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(n[0] * (i === 3 ? 1.25 : 1.06), t0);
      o.frequency.exponentialRampToValueAtTime(n[0] * 0.94, t0 + dur);
      var bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 4;
      bp.frequency.setValueAtTime(500, t0);
      bp.frequency.exponentialRampToValueAtTime(1500, t0 + dur * 0.5);
      bp.frequency.exponentialRampToValueAtTime(420, t0 + dur);
      var lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
      var g = a.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.26, t0 + 0.03);
      g.gain.setValueAtTime(0.24, t0 + dur * 0.7);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + 0.05);
      o.connect(bp); bp.connect(lp); lp.connect(g); g.connect(master);
      o.start(t0); o.stop(t0 + dur + 0.07);
    });
  }

  /* tuba "blurp" — the marching beat (gets faster as they thin out) */
  var BLURP = [233, 208, 185, 165];
  function blurp(n) {
    var a = ctx(); if (!a) return;
    var t0 = a.currentTime + 0.002;
    var f = BLURP[n % 4];
    var o = a.createOscillator(); o.type = 'square';
    o.frequency.setValueAtTime(f * 1.15, t0);
    o.frequency.exponentialRampToValueAtTime(f * 0.82, t0 + 0.13);
    var lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    var g = a.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.16, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16);
    o.connect(lp); lp.connect(g); g.connect(master);
    o.start(t0); o.stop(t0 + 0.18);
    nz(0.05, 0.05, t0);
  }

  /* fairground honk for the golden toilet */
  function honk() {
    var a = ctx(); if (!a) return;
    [0, 1, 2].forEach(function (i) {
      var t0 = a.currentTime + 0.01 + i * 0.11;
      var f = [523, 659, 784][i];
      [0, 3].forEach(function (det) {
        var o = a.createOscillator(); o.type = 'square';
        o.frequency.value = f * (1 + det * 0.004);
        var g = a.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.07, t0 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
        o.connect(g); g.connect(master);
        o.start(t0); o.stop(t0 + 0.22);
      });
    });
  }

  function splatSfx() {
    var a = ctx(); if (!a) return;
    var t0 = a.currentTime + 0.002;
    nz(0.12, 0.2, t0);
    var o = a.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(240, t0);
    o.frequency.exponentialRampToValueAtTime(60, t0 + 0.18);
    var g = a.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.2, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
    o.connect(g); g.connect(master);
    o.start(t0); o.stop(t0 + 0.22);
  }

  /* BIG BERHA's detonation in oscillators, for a page that has no sample bank:
     a falling body, a slap of air, a flutter tail and three debris ticks, on the
     same clock offsets the sample cue uses so the two are recognisably the same
     event. The synth bus is mono - nothing in this module pans - so o.pan is
     accepted and ignored rather than inventing a third path for one cue. */
  function kaboom(o) {
    var a = ctx(); if (!a) return false;
    o = o || {};
    var t0 = a.currentTime + 0.002;

    var body = a.createOscillator(); body.type = 'sawtooth';
    body.frequency.setValueAtTime(150, t0);
    body.frequency.exponentialRampToValueAtTime(24, t0 + 1.15);
    var lp = a.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900, t0);
    lp.frequency.exponentialRampToValueAtTime(130, t0 + 1.1);
    var bg = a.createGain();
    bg.gain.setValueAtTime(0.0001, t0);
    bg.gain.exponentialRampToValueAtTime(0.5, t0 + 0.03);
    bg.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.2);
    body.connect(lp); lp.connect(bg); bg.connect(master);
    body.start(t0); body.stop(t0 + 1.25);

    nz(0.22, 0.34, t0);                       /* the slap of displaced air */

    for (var i = 0; i < 7; i++) {             /* the flutter tail */
      var tt = t0 + 0.34 + i * 0.075;
      nz(0.06, 0.13 - i * 0.012, tt);
      var k = a.createOscillator(); k.type = 'square';
      k.frequency.setValueAtTime(300 - i * 26, tt);
      k.frequency.exponentialRampToValueAtTime(70, tt + 0.07);
      var kg = a.createGain();
      kg.gain.setValueAtTime(0.0001, tt);
      kg.gain.exponentialRampToValueAtTime(0.10 - i * 0.008, tt + 0.012);
      kg.gain.exponentialRampToValueAtTime(0.0001, tt + 0.08);
      k.connect(kg); kg.connect(master); k.start(tt); k.stop(tt + 0.1);
    }

    var tick = [0.62, 0.85, 1.04];            /* debris landing, wet at the end */
    for (var j = 0; j < tick.length; j++) {
      var tq = t0 + tick[j];
      var q = a.createOscillator(); q.type = 'triangle';
      q.frequency.setValueAtTime(420 - j * 90, tq);
      q.frequency.exponentialRampToValueAtTime(90, tq + 0.09);
      var qg = a.createGain();
      qg.gain.setValueAtTime(0.0001, tq);
      qg.gain.exponentialRampToValueAtTime(0.14 - j * 0.03, tq + 0.014);
      qg.gain.exponentialRampToValueAtTime(0.0001, tq + 0.1);
      q.connect(qg); qg.connect(master); q.start(tq); q.stop(tq + 0.12);
    }
    return true;
  }

  global.SFX = {
    resume: resume,
    /* share the sample player's context and bus — must happen before the first
       sound, otherwise a private context already owns the master chain */
    attach: function (a, node) {
      if (!a || !node || ac) return false;
      ext = a; sink = node; ac = a;     /* some helpers reach for ac directly */
      return true;
    },
    attached: function () { return !!ext; },
    context: function () { return ctx(); },
    setMuted: function (m) { muted = m; if (m && ac) { /* let tails die */ } },
    isMuted: function () { return muted; },
    fart: fart, fartSmall: fartSmall, fartBig: fartBig, groupFart: groupFart,
    raspberry: raspberry, squelch: squelch, thwock: thwock, plungerUp: plungerUp, fwip: fwip,
    flush: flush, trombone: trombone, blurp: blurp, honk: honk, splat: splatSfx,
    kaboom: kaboom
  };
})(typeof window !== 'undefined' ? window : globalThis);
