/* =====================================================================
   ASS INVADERS — ART (prototype)
   GPL-3.0-only — SPDX: GPL-3.0-only, full text in LICENSE.txt
   Copyright (C) 2026 sussjb99 — absolutely no warranty; see LICENSE.txt
   ---------------------------------------------------------------------
   All sprites are drawn procedurally with canvas paths + gradients and then
   BAKED once into an offscreen canvas at SS x supersampling. The game blits the
   baked sprite, so the simulation can stay at 256x320 while the art stays smooth
   and shaded. Every baked prop also exists as a PNG in assets/sprites/ and the
   file wins when it is present, so the art can be edited as art; the drawing
   code below is the fallback and the thing the files are diffed against.

   Cartoon outline trick: draw the body shape into an offscreen canvas,
   stamp that shape 12 times in a ring, paint the ring with the line
   colour (source-in), then stamp the body on top. That yields a perfect
   uniform outline around the union of overlapping shapes — which is how
   the two cheeks become one silhouette.

   Everything hangs off window.ART so demo.html and the game can share it.
   ===================================================================== */
(function (global) {
  'use strict';

  var SS = 2;                      // supersample factor used when baking
  var SCALE = 1;                   // world scale: bake every prop bigger
  var cache = {};
  var made = {};                   // key -> the arguments that drew it, for a redraw

  /* ---------------------------------------------------------- baking */
  function makeCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }

  /* bake(key, w, h, ow, drawFn, cutFn) -> {cv, w, h, pad}
     drawFn(g, w, h) draws the BODY only (no outline).
     cutFn(g, w, h) punches alpha out of the finished sprite.

     A prop is a PNG file when the file is there and a path drawing when it is
     not - same rule as the arses, same reason: the file is what you can open,
     edit and review, and the code is what keeps the game whole if it is missing.
     The record keeps the w/h/ow the *code* asked for and the file is fitted into
     that canvas, not the reverse, because a sprite's dimensions are its hitbox
     (shotBox, bombBox) and the umbrella's cover map is sampled from its alpha.
     A hand-painted file therefore changes what the game does, and it cannot
     silently change what a plunger hits. */
  function pngKey(key) { return 'sprites/prop-' + stem(key) + '.png'; }
  function stem(key) { return key.replace(/:[0-9.]+$/, '').replace(/:/g, '-'); }

  /* Listed, not discovered: the loader wants every variant decoded before the
     first frame, because a prop that springs into existence mid-dive would
     otherwise blit the fallback for one frame. */
  var PROP_VARIANTS = ['plungerShot-0', 'toilet-0', 'toilet-1', 'tp-0', 'tp-1', 'tp-2',
                       'poop-turd-0', 'poop-swirl-0', 'poop-soft-0',
                       'umb-ok', 'umb-insideout', 'splat-0', 'splat-1', 'splat-2', 'splat-3',
                       'fly-0', 'fly-1', 'puff-0', 'puff-1', 'puff-2'];
  if (global.ASSETS) {
    PROP_VARIANTS.forEach(function (v) { global.ASSETS.image('sprites/prop-' + v + '.png'); });
  }

  function fromPng(im, w, h, ow) {
    var pad = Math.ceil(ow * SS) + 1;
    var W = Math.ceil(w * SS) + pad * 2, H = Math.ceil(h * SS) + pad * 2;
    var cv = makeCanvas(W, H);
    var g = cv.getContext('2d');
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(im, 0, 0, W, H);
    return { cv: cv, w: w, h: h, pad: pad / SS, ow: ow };
  }

  function bake(key, w, h, ow, draw, cut) {
    if (cache[key]) return cache[key];
    /* Record how this prop is drawn *before* deciding where its pixels come
       from: the file path never reaches bakeProc, and a caller that cannot
       read back a tainted canvas needs the recipe either way. */
    made[key] = [w, h, ow, draw, cut];
    var im = global.ASSETS ? global.ASSETS.peek(pngKey(key)) : null;
    if (im) { cache[key] = fromPng(im, w, h, ow); return cache[key]; }
    return bakeProc(key, w, h, ow, draw, cut);
  }

  /* The drawing itself - paths, gradients, the 12-stamp cartoon outline. This is
     what bake-sprites writes the files from, and what --check compares them to;
     going through bake() there would compare a PNG against itself. */
  function bakeProc(key, w, h, ow, draw, cut) {
    if (cache[key]) return cache[key];
    /* Remember how this sprite was drawn. Anything that needs the pixels
       themselves - the umbrella cover map is sampled from the art's alpha -
       can then ask for a fresh procedural copy when the cached one cannot be
       read back, which is what happens on a file:// page that drew PNGs off
       the disk: the canvas is tainted and getImageData throws. */
    made[key] = [w, h, ow, draw, cut];
    var pad = Math.ceil(ow * SS) + 1;
    var W = Math.ceil(w * SS) + pad * 2, H = Math.ceil(h * SS) + pad * 2;

    var body = makeCanvas(W, H);
    var g = body.getContext('2d');
    g.translate(pad, pad);
    g.scale(SS, SS);
    draw(g, w, h);

    var out = makeCanvas(W, H);
    var o = out.getContext('2d');
    if (ow > 0) {
      for (let i = 0; i < 12; i++) {
        var a = i / 12 * Math.PI * 2;
        o.drawImage(body, pad + Math.cos(a) * ow * SS, pad + Math.sin(a) * ow * SS);
      }
      o.globalCompositeOperation = 'source-in';
      o.fillStyle = draw.line || '#2a1a12';
      o.fillRect(0, 0, W, H);
      o.globalCompositeOperation = 'source-over';
    }
    o.drawImage(body, 0, 0);

    if (cut) {                                 // cleft gap, punched last
      var k = out.getContext('2d');
      k.save();
      k.translate(pad, pad); k.scale(SS, SS);
      k.globalCompositeOperation = 'destination-out';
      cut(k, w, h);
      k.restore();
    }

    var s = { cv: out, w: w, h: h, pad: pad / SS, ow: ow };
    cache[key] = s;
    return s;
  }

  /* blit a baked sprite; (x,y) is the sprite's top-left in world px */
  function blit(c, s, x, y, sx, sy) {
    var w = s.cv.width / SS, h = s.cv.height / SS;
    if (sx === undefined) { c.drawImage(s.cv, x - s.pad, y - s.pad, w, h); return; }
    c.save();
    c.translate(x + s.w / 2, y + s.h / 2);
    c.scale(sx, sy);
    c.drawImage(s.cv, -s.pad - s.w / 2, -s.pad - s.h / 2, w, h);
    c.restore();
  }

  function blur(g, px) { try { g.filter = 'blur(' + px + 'px)'; } catch (e) {} }
  function unblur(g) { try { g.filter = 'none'; } catch (e) {} }

  /* --------------------------------------------------- shape helpers */
  /* Union of two tilted cheek ellipses. The tilt (hips wide at the top,
     cheeks converging at the bottom) plus a deep overlap notch at top and
     bottom centre is what makes the silhouette read as an arse rather than
     one big blob. spread: 0 = clenched, 1 = spread. */
  function geom(w, h, spread) {
    var rx = w * (0.255 + 0.020 * spread);
    var ry = h * (0.455 - 0.028 * spread);
    var off = rx * (0.66 + 0.14 * spread);   // 0.66 = clenched, 0.80 = spread
    var rot = 0.20 + 0.03 * spread;          // lobes splay outwards
    return {
      cx: w / 2, cy: h * 0.52, rx: rx, ry: ry, off: off, rot: rot,
      x: [w / 2 - off, w / 2 + off],
      y: [h * 0.52 - h * 0.014, h * 0.52 + h * 0.012],
      r: [-rot, rot],                        // left leans left, right leans right
      k: [1.05, 0.97]                        // left cheek slightly bigger
    };
  }
  function cheeksPath(g, G) {
    g.beginPath();
    for (var i = 0; i < 2; i++) {
      var rx = G.rx * G.k[i], ry = G.ry * G.k[i];
      g.moveTo(G.x[i] + rx * Math.cos(G.r[i]), G.y[i] + rx * Math.sin(G.r[i]));
      g.ellipse(G.x[i], G.y[i], rx, ry, G.r[i], 0, Math.PI * 2);
    }
  }

  /* ------------------------------------------------------- the arse */
  /* cfg: {skin:{hi,mid,lo,shade,line}, decor:{...}}
     frame: 0 = clench, 1 = spread  (the two march frames)             */
  function drawButt(g, w, h, cfg, frame) {
    var G = geom(w, h, frame);
    var sk = cfg.skin;
    g.lineJoin = 'round';
    g.lineCap = 'round';

    /* ---- base fill + volume ---------------------------------------- */
    cheeksPath(g, G);
    g.save();
    g.clip();

    var base = g.createLinearGradient(0, 0, w, h);
    base.addColorStop(0, sk.hi);
    base.addColorStop(0.55, sk.mid);
    base.addColorStop(1, sk.lo);
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);

    /* two specular lobes, top-outer of each cheek */
    for (var i = 0; i < 2; i++) {
      var lx = G.x[i] + (i ? G.rx * 0.35 : -G.rx * 0.35);
      var ly = G.y[i] - G.ry * 0.4;
      var rg = g.createRadialGradient(lx, ly, 0, lx, ly, G.rx * 1.5);
      rg.addColorStop(0, 'rgba(255,255,255,0.45)');
      rg.addColorStop(0.45, 'rgba(255,255,255,0.08)');
      rg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = rg;
      g.fillRect(0, 0, w, h);
    }

    /* dark underside / outer rim shading */
    var sh = g.createRadialGradient(G.cx, G.cy - G.ry * 0.2, G.ry * 0.4,
                                    G.cx, G.cy + G.ry * 0.35, G.rx * 3.2);
    sh.addColorStop(0, 'rgba(0,0,0,0)');
    sh.addColorStop(1, sk.shade);
    g.fillStyle = sh;
    g.fillRect(0, 0, w, h);

    /* cleft: horizontal squeeze toward the middle */
    var cl = g.createLinearGradient(G.cx - G.rx * 0.55, 0, G.cx + G.rx * 0.55, 0);
    cl.addColorStop(0, 'rgba(0,0,0,0)');
    cl.addColorStop(0.45, sk.shade);
    cl.addColorStop(0.5, sk.shade);
    cl.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = cl;
    g.fillRect(0, 0, w, h);

    /* the crease shadow band runs the full height of the silhouette */
    var cb = g.createLinearGradient(0, G.cy - G.ry, 0, G.cy + G.ry);
    cb.addColorStop(0, 'rgba(0,0,0,0.35)');
    cb.addColorStop(0.18, 'rgba(0,0,0,0)');
    cb.addColorStop(0.82, 'rgba(0,0,0,0)');
    cb.addColorStop(1, 'rgba(0,0,0,0.3)');
    g.fillStyle = cb;
    g.fillRect(0, 0, w, h);

    /* ---- decorations (clipped to the silhouette) ------------------- */
    var d = cfg.decor || {};

    if (d.tanline) {                        // pale band = "he forgot his SPF"
      g.save();
      g.beginPath();
      g.rect(0, h * 0.56, w, h);
      g.clip();
      g.fillStyle = 'rgba(255,246,232,0.5)';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(120,60,30,0.35)';
      g.lineWidth = Math.max(0.6, w * 0.02);
      g.beginPath();
      g.moveTo(0, h * 0.56); g.quadraticCurveTo(G.cx, h * 0.60, w, h * 0.56);
      g.stroke();
      g.restore();
    }

    if (d.denim) {                          // trucker: shorts wedged up
      var top = h * 0.02, bh = h * 0.34;
      var dj = g.createLinearGradient(0, top, 0, top + bh);
      dj.addColorStop(0, '#5c86b8');
      dj.addColorStop(1, '#2f4f74');
      g.fillStyle = dj;
      g.beginPath();
      g.moveTo(0, top); g.lineTo(w, top); g.lineTo(w, top + bh);
      g.quadraticCurveTo(G.cx, top + bh + h * 0.10, 0, top + bh);
      g.closePath(); g.fill();
      /* stitching */
      g.strokeStyle = '#e8c46a';
      g.lineWidth = Math.max(0.5, w * 0.018);
      g.setLineDash([w * 0.05, w * 0.045]);
      g.beginPath();
      g.moveTo(w * 0.06, top + bh * 0.55);
      g.quadraticCurveTo(G.cx, top + bh * 0.62, w * 0.94, top + bh * 0.55);
      g.stroke();
      /* back pocket on the right cheek */
      g.beginPath();
      g.moveTo(w * 0.60, top + bh * 0.45);
      g.lineTo(w * 0.84, top + bh * 0.42);
      g.lineTo(w * 0.82, top + bh * 1.05);
      g.lineTo(w * 0.62, top + bh * 1.02);
      g.closePath(); g.stroke();
      g.setLineDash([]);
      /* belt loops */
      g.fillStyle = '#3f6591';
      g.fillRect(w * 0.18, top, w * 0.05, bh * 0.85);
      g.fillRect(w * 0.74, top, w * 0.05, bh * 0.85);
    }

    if (d.freckles) {
      g.fillStyle = 'rgba(120,60,30,0.35)';
      var fr = [[0.30, 0.34], [0.24, 0.46], [0.36, 0.5], [0.68, 0.36], [0.74, 0.5], [0.63, 0.55]];
      for (var f = 0; f < fr.length; f++) {
        g.beginPath();
        g.ellipse(w * fr[f][0], h * fr[f][1], w * 0.014, w * 0.014, 0, 0, Math.PI * 2);
        g.fill();
      }
    }

    if (d.blush) {
      var bg = g.createRadialGradient(w * 0.22, h * 0.62, 0, w * 0.22, h * 0.62, w * 0.22);
      bg.addColorStop(0, 'rgba(255,90,110,0.55)');
      bg.addColorStop(1, 'rgba(255,90,110,0)');
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      var bg2 = g.createRadialGradient(w * 0.78, h * 0.62, 0, w * 0.78, h * 0.62, w * 0.22);
      bg2.addColorStop(0, 'rgba(255,90,110,0.55)');
      bg2.addColorStop(1, 'rgba(255,90,110,0)');
      g.fillStyle = bg2; g.fillRect(0, 0, w, h);
    }

    if (d.gloss) {                          // bubblegum shine
      blur(g, Math.max(0.6, w * 0.02));
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.beginPath();
      g.ellipse(w * 0.30, h * 0.28, w * 0.10, h * 0.06, -0.5, 0, Math.PI * 2);
      g.ellipse(w * 0.70, h * 0.30, w * 0.08, h * 0.05, 0.5, 0, Math.PI * 2);
      g.fill();
      unblur(g);
    }

    g.restore();

    /* ---- the crease (drawn inside the silhouette) ------------------ */
    g.save();
    cheeksPath(g, G); g.clip();
    /* soft shadow either side of the crack */
    blur(g, Math.max(0.8, w * 0.03));
    g.strokeStyle = 'rgba(30,12,4,0.65)';
    g.lineWidth = Math.max(2, w * 0.15);
    g.beginPath();
    g.moveTo(G.cx, G.cy - G.ry * 0.92);
    g.bezierCurveTo(G.cx - w * 0.015, G.cy - G.ry * 0.2,
                    G.cx + w * 0.015, G.cy + G.ry * 0.3,
                    G.cx, G.cy + G.ry * 0.95);
    g.stroke();
    unblur(g);
    /* the crack itself */
    g.strokeStyle = cfg.cleft || 'rgba(70,30,15,0.85)';
    g.lineWidth = Math.max(1.1, w * (frame ? 0.045 : 0.065));
    g.beginPath();
    g.moveTo(G.cx, G.cy - G.ry * 0.92);
    g.bezierCurveTo(G.cx - w * 0.015, G.cy - G.ry * 0.2,
                    G.cx + w * 0.015, G.cy + G.ry * 0.3,
                    G.cx, G.cy + G.ry * 0.95);
    g.stroke();
    /* cheek underhang: a dark tuck where the cheeks meet underneath */
    g.strokeStyle = 'rgba(30,12,4,0.45)';
    g.lineWidth = Math.max(0.8, w * 0.03);
    g.beginPath();
    g.arc(G.cx, G.cy + G.ry * 0.72, G.rx * 0.5, Math.PI * 0.15, Math.PI * 0.85);
    g.stroke();
    /* rim light on the outer edge of each cheek */
    g.strokeStyle = 'rgba(255,255,255,0.22)';
    g.lineWidth = Math.max(0.7, w * 0.028);
    for (var s2 = 0; s2 < 2; s2++) {
      g.beginPath();
      g.ellipse(G.x[s2], G.y[s2], G.rx * G.k[s2] * 0.86, G.ry * G.k[s2] * 0.86,
                G.r[s2], s2 ? -0.5 : Math.PI - 0.9, s2 ? 1.5 : Math.PI + 1.9);
      g.stroke();
    }
    g.restore();

    /* ---- decorations that stick out ------------------------------- */
    if (d.leaf) {                            // peach
      g.fillStyle = '#7a4a2a';
      g.fillRect(G.cx - w * 0.018, h * 0.02, w * 0.036, h * 0.14);
      g.fillStyle = '#3fa64a';
      g.beginPath();
      g.ellipse(G.cx + w * 0.09, h * 0.06, w * 0.10, h * 0.05, -0.55, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#2c7a36'; g.lineWidth = Math.max(0.5, w * 0.015);
      g.beginPath();
      g.moveTo(G.cx + w * 0.02, h * 0.09); g.lineTo(G.cx + w * 0.17, h * 0.03);
      g.stroke();
    }
    if (d.hat) {                             // boss party hat
      g.fillStyle = '#e8354f';
      g.beginPath();
      g.moveTo(G.cx, h * -0.16); g.lineTo(G.cx + w * 0.11, h * 0.12);
      g.lineTo(G.cx - w * 0.11, h * 0.12); g.closePath(); g.fill();
      g.fillStyle = '#ffd84a';
      g.beginPath(); g.arc(G.cx, h * -0.16, w * 0.045, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = Math.max(0.6, w * 0.015);
      g.beginPath(); g.moveTo(G.cx - w * 0.06, h * 0.04); g.lineTo(G.cx + w * 0.06, h * 0.0); g.stroke();
    }
    if (d.shades) {                          // boss sunglasses across the cleft
      var sy = G.cy - G.ry * 0.34, sw = w * 0.15, sh2 = h * 0.10;
      g.fillStyle = '#14161c';
      g.beginPath();
      g.roundRect(G.cx - sw - w * 0.015, sy - sh2 / 2, sw, sh2, sh2 * 0.35);
      g.roundRect(G.cx + w * 0.015, sy - sh2 / 2, sw, sh2, sh2 * 0.35);
      g.fill();
      g.fillRect(G.cx - w * 0.02, sy - sh2 * 0.12, w * 0.04, sh2 * 0.22);
      g.fillStyle = 'rgba(255,255,255,0.22)';
      g.beginPath();
      g.ellipse(G.cx - sw * 0.6, sy - sh2 * 0.18, sw * 0.28, sh2 * 0.16, -0.4, 0, Math.PI * 2);
      g.fill();
    }
  }

  var BUTT = {
    /* top row: small + fast, worth the most */
    peach: { w: 30, h: 26, line: '#7d3b1c',
      skin: { hi: '#ffd9a8', mid: '#ffab63', lo: '#e2793c', shade: 'rgba(150,60,20,0.45)' },
      cleft: 'rgba(150,65,25,0.7)', decor: { leaf: 1, blush: 1 } },
    gum: { w: 32, h: 28, line: '#8d2f56',
      skin: { hi: '#ffd2e6', mid: '#ff8fbd', lo: '#e0568d', shade: 'rgba(150,25,70,0.4)' },
      cleft: 'rgba(150,30,70,0.65)', decor: { gloss: 1, blush: 1 } },
    ruddy: { w: 34, h: 30, line: '#6d3d1c',
      skin: { hi: '#ffe3c0', mid: '#eeb183', lo: '#c8834f', shade: 'rgba(110,55,20,0.45)' },
      cleft: 'rgba(105,55,25,0.7)', decor: { tanline: 1, freckles: 1 } },
    trucker: { w: 38, h: 32, line: '#4a2a14',
      skin: { hi: '#ffe8d2', mid: '#f2c39c', lo: '#cf9b71', shade: 'rgba(120,70,35,0.4)' },
      cleft: 'rgba(110,60,30,0.7)', decor: { denim: 1 } },
    boss: { w: 58, h: 48, line: '#5a3318',
      skin: { hi: '#fff0dd', mid: '#f5cfa8', lo: '#c99a6e', shade: 'rgba(120,70,35,0.42)' },
      cleft: 'rgba(110,60,30,0.75)', decor: { shades: 1, hat: 1, blush: 1, gloss: 1 } }
  };

  /* the crack between the cheeks, punched out of the finished sprite so
     the outline ring cannot fill it in. frame 0 = clenched (shallow),
     frame 1 = spread (deep) — that is the march animation. */
  function cleftCut(frame) {
    return function (g, w, h) {
      var G = geom(w, h, frame);
      var gap = w * (frame ? 0.085 : 0.055);
      var top = G.cy + G.ry * (frame ? 0.28 : 0.44);
      g.beginPath();
      g.moveTo(G.cx - gap, h + 2);
      g.quadraticCurveTo(G.cx - gap * 0.30, top, G.cx, top - h * 0.05);
      g.quadraticCurveTo(G.cx + gap * 0.30, top, G.cx + gap, h + 2);
      g.closePath();
      g.fill();
    };
  }

  function butt(kind, frame) {
    var c = BUTT[kind];
    return bake('butt:' + kind + ':' + frame, c.w, c.h, Math.max(1, c.w * 0.045),
      function (g, w, h) {
        g.line = c.line;
        drawButt(g, w, h, c, frame);
      }, cleftCut(frame));
  }

  /* ------------------------------------------------- fart propulsion */
  function puff(i) {
    return bake('puff:' + i + ':' + SCALE, 22 * SCALE, 12 * SCALE, 0, function (g, w, h) {
      var n = [[0.5, 0.55, 0.34], [0.24, 0.6, 0.2], [0.76, 0.62, 0.19], [0.4, 0.3, 0.15], [0.66, 0.34, 0.13]];
      g.fillStyle = 'rgba(150,220,90,0.5)';
      for (var k = 0; k < n.length; k++) {
        var s = 0.75 + i * 0.16;
        g.beginPath();
        g.ellipse(w * n[k][0], h * n[k][1], w * n[k][2] * s, h * n[k][2] * s * 1.4, 0, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = 'rgba(210,255,150,0.45)';
      g.beginPath(); g.ellipse(w * 0.42, h * 0.4, w * 0.12, h * 0.16, 0, 0, Math.PI * 2); g.fill();
    });
  }

  /* ---------------------------------------------------------- poops */
  function poopSpiral(g, w, h, tier, yTop, yBot, wid) {
    /* one squashed blob of the swirl */
    g.beginPath();
    g.moveTo(w / 2 - wid, yBot);
    g.bezierCurveTo(w / 2 - wid * 1.15, yBot - (yBot - yTop) * 0.9,
                    w / 2 - wid * 0.7, yTop, w / 2, yTop);
    g.bezierCurveTo(w / 2 + wid * 0.7, yTop,
                    w / 2 + wid * 1.15, yBot - (yBot - yTop) * 0.9,
                    w / 2 + wid, yBot);
    g.bezierCurveTo(w / 2 + wid * 0.5, yBot + tier * 0.3,
                    w / 2 - wid * 0.5, yBot + tier * 0.3,
                    w / 2 - wid, yBot);
    g.closePath();
  }
  function drawPoop(g, w, h, cfg) {
    var c = cfg.col;
    var tiers = 3;
    /* stacked swirl, widest at the bottom */
    for (var i = 0; i < tiers; i++) {
      var t = i / tiers;
      var yBot = h * (0.94 - t * 0.28);
      var yTop = yBot - h * 0.30;
      var wid = w * (0.36 - t * 0.10);
      var grad = g.createLinearGradient(w * 0.2, yTop, w * 0.8, yBot);
      grad.addColorStop(0, c.hi);
      grad.addColorStop(0.6, c.mid);
      grad.addColorStop(1, c.lo);
      g.fillStyle = grad;
      poopSpiral(g, w, h, h * 0.3, yTop, yBot, wid);
      g.fill();
      /* rim light along the top of each tier so the swirl reads stacked */
      g.strokeStyle = 'rgba(255,232,190,0.4)';
      g.lineWidth = Math.max(0.6, w * 0.045);
      g.beginPath();
      g.ellipse(w / 2, yTop + h * 0.015, wid * 0.82, h * 0.05, 0, Math.PI, Math.PI * 2);
      g.stroke();
      /* seam shadow under each tier */
      g.fillStyle = 'rgba(40,20,10,0.35)';
      g.beginPath();
      g.ellipse(w / 2, yBot, wid * 0.92, h * 0.05, 0, 0, Math.PI * 2);
      g.fill();
    }
    /* top tip */
    g.fillStyle = c.hi;
    g.beginPath();
    g.moveTo(w / 2 - w * 0.10, h * 0.20);
    g.quadraticCurveTo(w / 2, h * 0.02, w / 2 + w * 0.13, h * 0.19);
    g.quadraticCurveTo(w / 2, h * 0.26, w / 2 - w * 0.10, h * 0.20);
    g.fill();
    /* glossy highlights */
    g.fillStyle = 'rgba(255,255,255,0.28)';
    g.beginPath();
    g.ellipse(w * 0.33, h * 0.66, w * 0.09, h * 0.05, -0.5, 0, Math.PI * 2);
    g.ellipse(w * 0.36, h * 0.42, w * 0.07, h * 0.04, -0.5, 0, Math.PI * 2);
    g.fill();
    if (cfg.eyes) {                          // googly eyes = instant comedy
      for (var e = 0; e < 2; e++) {
        var ex = w * (e ? 0.61 : 0.39), ey = h * 0.55;
        g.fillStyle = '#fff';
        g.beginPath(); g.ellipse(ex, ey, w * 0.11, h * 0.075, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#1b1208';
        g.beginPath(); g.arc(ex + (cfg.look || 0) * w * 0.04, ey + h * 0.01, w * 0.05, 0, Math.PI * 2); g.fill();
      }
    }
  }
  var POOP = {
    turd: { w: 14, h: 14, line: '#241407', eyes: 0,
      col: { hi: '#d29a5e', mid: '#a76f38', lo: '#7a4c22' } },
    swirl: { w: 16, h: 18, line: '#241407', eyes: 1,
      col: { hi: '#dda66a', mid: '#b0773d', lo: '#7f5026' } },
    soft: { w: 18, h: 20, line: '#2c1a0a', eyes: 1, gloss: 1,
      col: { hi: '#e8b478', mid: '#bc8145', lo: '#8a5828' } }
  };
  function poop(kind, frame) {
    var c = POOP[kind], W = c.w * SCALE, H = c.h * SCALE;
    return bake('poop:' + kind + ':' + (frame || 0) + ':' + SCALE, W, H, Math.max(1, W * 0.09),
      function (g, w, h) {
        g.line = c.line;
        g.save();
        if (frame) { g.translate(w / 2, h); g.rotate(Math.sin(frame) * 0.16); g.translate(-w / 2, -h); }
        drawPoop(g, W, H, { col: c.col, eyes: c.eyes, look: frame ? 1 : 0 });
        g.restore();
      });
  }

  /* --------------------------------------------------- toilet paper */
  /* The shot used to be an unrolling loo-paper roll: a wobbling ribbon that
     tapered down behind it. Two problems, both of them legibility. The ribbon
     WAVED, so it read as something alive rather than something thrown; and it
     hung below the roll while the roll flew UP, so the direction of travel was
     a guess. Now it is what the thrower is actually holding: a plunger, rubber
     cup leading, wooden handle trailing, and two straight ink speed lines that
     do not move. Nothing waves. */
  function plungerShot() {
    return bake('plungerShot:0:' + SCALE, 16 * SCALE, 26 * SCALE, Math.max(0.9, 0.8), function (g, w, h) {
      g.lineJoin = 'round';
      /* the handle trails below */
      g.beginPath();
      g.moveTo(w * 0.43, h * 0.44); g.lineTo(w * 0.57, h * 0.44);
      g.lineTo(w * 0.57, h * 0.95);
      g.quadraticCurveTo(w * 0.5, h * 1.0, w * 0.43, h * 0.95);
      g.closePath();
      g.fillStyle = '#c9955c'; g.fill();
      g.strokeStyle = '#22150c'; g.lineWidth = Math.max(0.7, w * 0.06); g.stroke();
      /* THE BELL LEADS. The wide rubber cup is at the top and the handle
         trails below, which is what makes the silhouette say "up" on its own:
         a plunger drawn the other way up is an arrow pointing down, and that
         is the direction confusion the waving paper tail used to cause.
         Measured, not assumed: the widest row of the baked sprite has to sit
         in the top half (test/fork-check.mjs checks it). */
      g.beginPath();                                   /* the bell */
      g.moveTo(w * 0.16, h * 0.44);
      g.quadraticCurveTo(w * 0.17, h * 0.30, w * 0.24, h * 0.20);
      g.quadraticCurveTo(w * 0.5, h * 0.06, w * 0.76, h * 0.20);
      g.quadraticCurveTo(w * 0.83, h * 0.30, w * 0.84, h * 0.44);
      g.closePath();
      g.fillStyle = '#b8433f'; g.fill();
      g.strokeStyle = '#22150c'; g.lineWidth = Math.max(0.7, w * 0.06); g.stroke();
      g.beginPath();                                   /* the open rim */
      g.moveTo(w * 0.12, h * 0.44); g.lineTo(w * 0.88, h * 0.44);
      g.lineTo(w * 0.88, h * 0.34); g.lineTo(w * 0.12, h * 0.34);
      g.closePath();
      g.fillStyle = '#8f2f2c'; g.fill(); g.stroke();
      /* straight, still motion lines below the handle: the only thing that
         says speed here, and none of it waves */
      g.strokeStyle = 'rgba(34,21,12,0.55)'; g.lineWidth = Math.max(0.6, w * 0.05);
      g.beginPath(); g.moveTo(w * 0.14, h * 0.56); g.lineTo(w * 0.14, h * 0.80); g.stroke();
      g.beginPath(); g.moveTo(w * 0.86, h * 0.62); g.lineTo(w * 0.86, h * 0.86); g.stroke();
    });
  }

  function tp(frame) {                       // shot: unrolling stream
    return bake('tp:' + frame + ':' + SCALE, 14 * SCALE, 24 * SCALE, Math.max(0.9, 0.7), function (g, w, h) {
      var ph = frame * Math.PI * 2 / 3;
      var sw = w * 0.24;                      // stream is much narrower than the roll
      /* the trailing stream: a wobbling ribbon that tapers away */
      for (var i = 0; i < 6; i++) {
        var t0 = i / 6, t1 = (i + 1) / 6;
        var yA = h * (0.40 + t0 * 0.60), yB = h * (0.40 + t1 * 0.60);
        var xA = w * 0.5 + Math.sin(ph + t0 * 5.2) * w * 0.30 * t0;
        var xB = w * 0.5 + Math.sin(ph + t1 * 5.2) * w * 0.30 * t1;
        var wa = sw * (1 - t0 * 0.45), wb = sw * (1 - t1 * 0.45);
        g.fillStyle = (i % 2) ? '#eef3f9' : '#ffffff';
        g.beginPath();
        g.moveTo(xA - wa / 2, yA); g.lineTo(xA + wa / 2, yA);
        g.lineTo(xB + wb / 2, yB); g.lineTo(xB - wb / 2, yB);
        g.closePath(); g.fill();
        g.strokeStyle = 'rgba(140,165,200,0.5)';
        g.lineWidth = Math.max(0.4, w * 0.035);
        g.beginPath(); g.moveTo(xA, yA); g.lineTo(xB, yB); g.stroke();
      }
      /* perforation dashes down the middle of the stream */
      g.strokeStyle = 'rgba(120,145,185,0.55)';
      g.lineWidth = Math.max(0.5, w * 0.05);
      g.setLineDash([w * 0.06, w * 0.07]);
      g.beginPath();
      g.moveTo(w * 0.5, h * 0.42);
      g.quadraticCurveTo(w * 0.5 + Math.sin(ph + 2.6) * w * 0.3, h * 0.7,
                         w * 0.5 + Math.sin(ph + 5.2) * w * 0.3, h * 0.99);
      g.stroke();
      g.setLineDash([]);
      /* the roll: a fat cylinder with a cardboard core */
      var rg = g.createLinearGradient(0, h * 0.06, 0, h * 0.44);
      rg.addColorStop(0, '#ffffff');
      rg.addColorStop(0.65, '#eef2f8');
      rg.addColorStop(1, '#c3cfdc');
      g.fillStyle = rg;
      g.beginPath();
      g.roundRect(w * 0.06, h * 0.06, w * 0.88, h * 0.34, [h * 0.17, h * 0.17, h * 0.05, h * 0.05]);
      g.fill();
      /* ply seams */
      g.strokeStyle = 'rgba(110,132,165,0.75)';
      g.lineWidth = Math.max(0.5, w * 0.045);
      g.beginPath();
      g.moveTo(w * 0.30, h * 0.08); g.lineTo(w * 0.30, h * 0.38);
      g.moveTo(w * 0.70, h * 0.08); g.lineTo(w * 0.70, h * 0.38);
      g.stroke();
      /* cardboard core */
      g.fillStyle = '#cf9650';
      g.beginPath(); g.ellipse(w * 0.5, h * 0.075, w * 0.26, h * 0.055, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#8d5f2e';
      g.beginPath(); g.ellipse(w * 0.5, h * 0.075, w * 0.11, h * 0.026, 0, 0, Math.PI * 2); g.fill();
      /* unrolling lip where the stream leaves the roll */
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.moveTo(w * 0.5 - sw * 0.55, h * 0.38);
      g.quadraticCurveTo(w * 0.5, h * 0.5, w * 0.5 + sw * 0.55, h * 0.38);
      g.closePath(); g.fill();
    });
  }

  /* ------------------------------------------------------- plunger */
  function plunger() {
    return bake('plunger:' + SCALE, 16 * SCALE, 24 * SCALE, 1, function (g, w, h) {
      g.line = '#3b2a1c';
      /* handle */
      var hg = g.createLinearGradient(w * 0.3, 0, w * 0.7, 0);
      hg.addColorStop(0, '#9d6f3c'); hg.addColorStop(0.45, '#f0d3a4'); hg.addColorStop(1, '#8d6234');
      g.fillStyle = hg;
      g.beginPath(); g.roundRect(w * 0.36, h * 0.03, w * 0.28, h * 0.44, w * 0.10); g.fill();
      g.fillStyle = '#b9884e';
      g.beginPath(); g.roundRect(w * 0.26, h * 0.0, w * 0.48, h * 0.10, w * 0.13); g.fill();
      /* rubber cup: a bell, widest at the rim */
      var cg = g.createLinearGradient(w * 0.1, h * 0.5, w * 0.9, h);
      cg.addColorStop(0, '#ff7a6a'); cg.addColorStop(0.45, '#e2483f'); cg.addColorStop(1, '#8e1a17');
      g.fillStyle = cg;
      g.beginPath();
      g.moveTo(w * 0.42, h * 0.46);
      g.lineTo(w * 0.58, h * 0.46);
      g.bezierCurveTo(w * 0.72, h * 0.52, w * 0.92, h * 0.66, w * 0.95, h * 0.84);
      g.lineTo(w * 0.05, h * 0.84);
      g.bezierCurveTo(w * 0.08, h * 0.66, w * 0.28, h * 0.52, w * 0.42, h * 0.46);
      g.closePath(); g.fill();
      /* ridges on the bell */
      g.strokeStyle = 'rgba(120,20,18,0.55)';
      g.lineWidth = Math.max(0.6, w * 0.05);
      [0.60, 0.72].forEach(function (yy) {
        g.beginPath();
        g.moveTo(w * 0.12, h * yy); g.quadraticCurveTo(w * 0.5, h * (yy + 0.05), w * 0.88, h * yy);
        g.stroke();
      });
      /* rim */
      g.fillStyle = '#7e1514';
      g.beginPath(); g.roundRect(w * 0.03, h * 0.83, w * 0.94, h * 0.13, w * 0.06); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.beginPath(); g.roundRect(w * 0.05, h * 0.84, w * 0.5, h * 0.04, w * 0.02); g.fill();
      /* specular on the bell */
      g.strokeStyle = 'rgba(255,255,255,0.4)'; g.lineWidth = Math.max(0.7, w * 0.06);
      g.beginPath(); g.moveTo(w * 0.22, h * 0.68); g.quadraticCurveTo(w * 0.36, h * 0.56, w * 0.42, h * 0.5); g.stroke();
    });
  }

  /* ------------------------------------------- the player: a toilet */
  /* Front view: tank lid peeking behind, seat ring with water, bowl,
     pedestal foot — and a plunger standing up out of the bowl.        */
  function toilet(frame) {                   // frame 0 idle, 1 = recoil
    return bake('toilet:' + frame + ':' + SCALE, 36 * SCALE, 28 * SCALE, 1, function (g, w, h) {
      var cx = w / 2, rec = frame ? h * 0.10 : 0;
      g.line = '#3f4c58';

      /* ---- bowl + pedestal (one silhouette, so the outline wraps it) */
      var pg = g.createLinearGradient(0, 0, w, 0);
      pg.addColorStop(0, '#8fa3b6'); pg.addColorStop(0.28, '#ffffff');
      pg.addColorStop(0.62, '#eaf1f7'); pg.addColorStop(1, '#7f95a9');
      g.fillStyle = pg;
      g.beginPath();
      g.moveTo(w * 0.13, h * 0.40);
      g.bezierCurveTo(w * 0.11, h * 0.62, w * 0.28, h * 0.70, w * 0.32, h * 0.80);
      g.lineTo(w * 0.30, h * 0.93);
      g.lineTo(w * 0.70, h * 0.93);
      g.lineTo(w * 0.68, h * 0.80);
      g.bezierCurveTo(w * 0.72, h * 0.70, w * 0.89, h * 0.62, w * 0.87, h * 0.40);
      g.closePath(); g.fill();
      /* foot */
      g.fillStyle = pg;
      g.beginPath(); g.roundRect(w * 0.20, h * 0.90, w * 0.60, h * 0.08, h * 0.04); g.fill();
      /* pedestal shading */
      g.fillStyle = 'rgba(70,90,110,0.25)';
      g.beginPath();
      g.moveTo(w * 0.30, h * 0.82); g.lineTo(w * 0.70, h * 0.82);
      g.lineTo(w * 0.68, h * 0.92); g.lineTo(w * 0.32, h * 0.92);
      g.closePath(); g.fill();

      /* ---- cistern lid peeking from behind */
      var tg = g.createLinearGradient(0, h * 0.12, 0, h * 0.3);
      tg.addColorStop(0, '#ffffff'); tg.addColorStop(1, '#9db0c2');
      g.fillStyle = tg;
      g.beginPath(); g.roundRect(w * 0.18, h * 0.13, w * 0.64, h * 0.16, w * 0.05); g.fill();
      g.strokeStyle = 'rgba(70,90,110,0.5)'; g.lineWidth = Math.max(0.6, w * 0.02);
      g.beginPath(); g.moveTo(w * 0.20, h * 0.26); g.lineTo(w * 0.80, h * 0.26); g.stroke();
      /* flush lever */
      g.strokeStyle = '#7f95a9'; g.lineWidth = Math.max(0.9, w * 0.035);
      g.beginPath(); g.moveTo(w * 0.22, h * 0.16); g.lineTo(w * 0.10, h * 0.24); g.stroke();
      g.fillStyle = '#7f95a9';
      g.beginPath(); g.arc(w * 0.09, h * 0.25, w * 0.03, 0, Math.PI * 2); g.fill();

      /* ---- seat ring + bowl opening + water */
      g.fillStyle = '#f2f7fb';
      g.beginPath(); g.ellipse(cx, h * 0.40, w * 0.40, h * 0.15, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#8ea3b6'; g.lineWidth = Math.max(0.8, w * 0.03);
      g.beginPath(); g.ellipse(cx, h * 0.40, w * 0.40, h * 0.15, 0, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#5f7688';
      g.beginPath(); g.ellipse(cx, h * 0.41, w * 0.31, h * 0.105, 0, 0, Math.PI * 2); g.fill();
      var wg = g.createLinearGradient(0, h * 0.34, 0, h * 0.5);
      wg.addColorStop(0, '#bfe4f2'); wg.addColorStop(1, '#6fa9c6');
      g.fillStyle = wg;
      g.beginPath(); g.ellipse(cx, h * 0.425, w * 0.27, h * 0.085, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = Math.max(0.5, w * 0.02);
      g.beginPath(); g.ellipse(cx - w * 0.10, h * 0.40, w * 0.08, h * 0.02, -0.2, 0, Math.PI * 2); g.stroke();

      /* ---- the plunger barrel, poking up out of the bowl */
      g.save();
      g.translate(0, rec);
      var hg = g.createLinearGradient(w * 0.42, 0, w * 0.58, 0);
      hg.addColorStop(0, '#8d6234'); hg.addColorStop(0.45, '#f0d3a4'); hg.addColorStop(1, '#8d6234');
      g.fillStyle = hg;
      g.beginPath(); g.roundRect(w * 0.43, h * 0.02, w * 0.14, h * 0.40, w * 0.04); g.fill();
      /* rubber cup on the muzzle */
      var cg = g.createLinearGradient(w * 0.28, 0, w * 0.72, 0);
      cg.addColorStop(0, '#8e1a17'); cg.addColorStop(0.45, '#e2483f'); cg.addColorStop(1, '#8e1a17');
      g.fillStyle = cg;
      g.beginPath(); g.roundRect(w * 0.29, h * 0.0, w * 0.42, h * 0.13, w * 0.06); g.fill();
      g.fillStyle = '#7e1514';
      g.beginPath(); g.roundRect(w * 0.31, h * 0.10, w * 0.38, h * 0.045, w * 0.02); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.4)'; g.lineWidth = Math.max(0.6, w * 0.03);
      g.beginPath(); g.moveTo(w * 0.34, h * 0.05); g.lineTo(w * 0.44, h * 0.03); g.stroke();
      g.restore();

      /* ground shadow */
      g.fillStyle = 'rgba(0,0,0,0.28)';
      g.beginPath(); g.ellipse(cx, h * 0.98, w * 0.40, h * 0.035, 0, 0, Math.PI * 2); g.fill();
    });
  }

  /* -------------------------------------------------- umbrellas!! */
  function canopy(g, w, h, state) {
    var cx = w / 2, base = h * 0.58, r = w * 0.47, dy = r * 0.92;
    var seg = ['#e8354f', '#fbf6ee', '#e8354f', '#fbf6ee', '#e8354f'];
    var dark = ['#a11f34', '#b9b3a8', '#a11f34', '#b9b3a8', '#a11f34'];
    var inv = state === 'insideout';
    var n = 5;
    function pt(a) {
      return [cx + Math.cos(a) * r, base + Math.sin(a) * dy];
    }
    for (var i = 0; i < n; i++) {
      var a0 = Math.PI + (i / n) * Math.PI, a1 = Math.PI + ((i + 1) / n) * Math.PI;
      var p0 = pt(a0), p1 = pt(a1);
      var sg = g.createLinearGradient(p0[0], base - dy, p1[0], base);
      sg.addColorStop(0, seg[i]); sg.addColorStop(1, dark[i]);
      g.fillStyle = sg;
      g.beginPath();
      g.moveTo(p0[0], p0[1]);
      if (!inv) {
        g.ellipse(cx, base, r, dy, 0, a0, a1);
        /* scalloped hem: the fabric sags between each rib tip */
        g.quadraticCurveTo((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2 + h * 0.09, p1[0], p1[1]);
      } else {
        /* flipped inside out: the panels snap upward into spikes */
        var mx = (p0[0] + p1[0]) / 2;
        g.lineTo(mx, base - dy * (1.15 + (i === 2 ? 0.25 : 0)));
        g.lineTo(p1[0], p1[1]);
      }
      g.closePath();
      g.fill();
      /* rib between panels */
      g.strokeStyle = 'rgba(60,18,22,0.55)';
      g.lineWidth = Math.max(0.6, w * 0.016);
      g.stroke();
    }
    /* sheen across the dome */
    var sh = g.createRadialGradient(cx - r * 0.3, base - dy * 0.75, 0,
                                    cx - r * 0.3, base - dy * 0.75, r * 1.5);
    sh.addColorStop(0, 'rgba(255,255,255,0.4)');
    sh.addColorStop(0.5, 'rgba(255,255,255,0.05)');
    sh.addColorStop(1, 'rgba(0,0,0,0.25)');
    if (!inv) {
      g.fillStyle = sh;
      g.beginPath();
      g.ellipse(cx, base, r, dy, 0, Math.PI, Math.PI * 2);
      g.closePath(); g.fill();
    } else {
      /* inverted: pale lining on the underside of the flipped panels */
      g.fillStyle = 'rgba(255,235,235,0.25)';
      for (var k = 0; k < n; k++) {
        var a0 = Math.PI + k / n * Math.PI, a1 = Math.PI + (k + 1) / n * Math.PI;
        var q0 = pt(a0), q1 = pt(a1), mx = (q0[0] + q1[0]) / 2;
        g.beginPath();
        g.moveTo(q0[0], q0[1]);
        g.lineTo(mx, base - dy * (1.15 + (k === 2 ? 0.25 : 0)) + dy * 0.22);
        g.lineTo(q1[0], q1[1]);
        g.closePath(); g.fill();
      }
    }
    /* ferrule spike on top */
    g.fillStyle = '#d8b02c';
    g.beginPath();
    g.moveTo(cx - w * 0.02, inv ? base - dy * 0.5 : base - dy * 0.95);
    g.lineTo(cx + w * 0.02, inv ? base - dy * 0.5 : base - dy * 0.95);
    g.lineTo(cx, inv ? base - dy * 0.2 : base - dy * 1.30);
    g.closePath(); g.fill();
  }
  function umbrella(state) {                 // ok | holes | ribs | insideout
    return bake('umb:' + state + ':' + SCALE, 46 * SCALE, 38 * SCALE, 1, function (g, w, h) {
      var cx = w / 2, base = h * 0.58, r = w * 0.47, dy = r * 0.92;
      g.line = '#2b2028';
      if (state === 'ribs') {
        g.strokeStyle = '#e8eef6';
        g.lineWidth = Math.max(1, w * 0.026);
        for (var i = 0; i <= 5; i++) {
          var a = Math.PI + i / 5 * Math.PI;
          g.beginPath();
          g.moveTo(cx, base - dy * 0.8);
          g.quadraticCurveTo(cx + Math.cos(a) * r * 0.55, base + Math.sin(a) * dy * 0.55,
                             cx + Math.cos(a) * r, base + Math.sin(a) * dy);
          g.stroke();
        }
        g.fillStyle = 'rgba(232,53,79,0.8)';   // tatters still clinging on
        g.beginPath(); g.ellipse(cx - r * 0.5, base - dy * 0.25, w * 0.10, h * 0.07, 0.4, 0, Math.PI * 2); g.fill();
        g.beginPath(); g.ellipse(cx + r * 0.55, base - dy * 0.05, w * 0.08, h * 0.06, -0.3, 0, Math.PI * 2); g.fill();
        g.beginPath(); g.ellipse(cx - r * 0.05, base - dy * 0.7, w * 0.12, h * 0.05, 0, 0, Math.PI * 2); g.fill();
      } else {
        canopy(g, w, h, state);
      }
      /* pole */
      var pl = g.createLinearGradient(cx - w * 0.02, 0, cx + w * 0.02, 0);
      pl.addColorStop(0, '#8e9aa6'); pl.addColorStop(0.4, '#f2f6fa'); pl.addColorStop(1, '#7d8894');
      g.strokeStyle = pl;
      g.lineWidth = Math.max(1.3, w * 0.035);
      g.beginPath();
      g.moveTo(cx, base - dy * 0.5); g.lineTo(cx, h * 0.86);
      g.stroke();
      /* wooden J handle */
      if (state !== 'ribs') {
        var hg = g.createLinearGradient(cx, h * 0.84, cx, h * 0.98);
        hg.addColorStop(0, '#e0aa6a'); hg.addColorStop(1, '#9d6a30');
        g.strokeStyle = hg; g.lineWidth = Math.max(1.6, w * 0.048);
        g.beginPath();
        g.arc(cx + w * 0.065, h * 0.87, w * 0.065, Math.PI * 0.5, Math.PI * 1.55, true);
        g.stroke();
      }
      if (state === 'holes') {               // torn holes (alpha punches)
        g.globalCompositeOperation = 'destination-out';
        var hs = [[0.34, 0.40, 0.075], [0.55, 0.26, 0.06], [0.68, 0.46, 0.085], [0.46, 0.5, 0.05]];
        for (var k = 0; k < hs.length; k++) {
          g.beginPath();
          for (let s = 0; s <= 9; s++) {
            var aa = -Math.PI / 2 + s / 9 * Math.PI * 2;
            var rr = w * hs[k][2] * (0.62 + ((s * 37) % 11) / 20);
            var x = w * hs[k][0] + Math.cos(aa) * rr, y = h * hs[k][1] + Math.sin(aa) * rr * 1.6;
            if (s === 0) g.moveTo(x, y); else g.lineTo(x, y);
          }
          g.closePath(); g.fill();
        }
        g.globalCompositeOperation = 'source-over';
      }
    });
  }

  /* ------------------------------------------------- splat / debris */
  function splat(frame) {                    // 0..3
    return bake('splat:' + frame + ':' + SCALE, 30 * SCALE, 20 * SCALE, 0, function (g, w, h) {
      var p = (frame + 1) / 4;
      g.fillStyle = 'rgba(120,72,36,' + (0.95 - frame * 0.12) + ')';
      g.beginPath();
      var n = 9, cx = w / 2, cy = h * 0.55;
      for (var i = 0; i <= n * 2; i++) {
        var a = i / (n * 2) * Math.PI * 2;
        var jag = (i % 2) ? 0.42 : 1;
        var rr = w * 0.44 * jag * p;
        var x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr * 0.62;
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.closePath(); g.fill();
      g.fillStyle = 'rgba(90,52,24,0.9)';
      for (var d = 0; d < 4; d++) {
        var da = d * 1.7 + frame * 0.3;
        g.beginPath();
        g.arc(cx + Math.cos(da) * w * 0.5 * p, cy + Math.sin(da) * h * 0.45 * p,
              w * 0.05 * p, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = 'rgba(255,255,255,0.25)';
      g.beginPath(); g.ellipse(cx - w * 0.1, cy - h * 0.12, w * 0.12, h * 0.07, -0.4, 0, Math.PI * 2); g.fill();
    });
  }
  function fly(frame) {
    return bake('fly:' + frame + ':' + SCALE, 7 * SCALE, 6 * SCALE, 0, function (g, w, h) {
      g.fillStyle = '#1d1d22';
      g.beginPath(); g.ellipse(w * 0.55, h * 0.6, w * 0.3, h * 0.28, -0.2, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(w * 0.78, h * 0.45, w * 0.16, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(220,235,255,0.75)';
      var lift = frame ? -0.5 : 0.35;
      g.beginPath(); g.ellipse(w * 0.4, h * (0.35 + lift * 0.15), w * 0.28, h * 0.2, -0.5, 0, Math.PI * 2); g.fill();
    });
  }

  /* stink haze: drawn live (not baked) — wobbling green rings */
  function stink(c, x, y, r, t, alpha) {
    c.save();
    for (var i = 0; i < 3; i++) {
      var rr = r * (0.55 + i * 0.3) * (1 + 0.06 * Math.sin(t * 3 + i));
      c.strokeStyle = 'rgba(140,220,90,' + (alpha * (1 - i * 0.28)) + ')';
      c.lineWidth = 1.5 + i * 0.5;
      c.beginPath();
      for (var k = 0; k <= 24; k++) {
        var a = k / 24 * Math.PI * 2;
        var wob = 1 + 0.10 * Math.sin(a * 5 + t * 4 + i);
        var px = x + Math.cos(a) * rr * wob, py = y + Math.sin(a) * rr * wob * 0.8;
        if (k === 0) c.moveTo(px, py); else c.lineTo(px, py);
      }
      c.closePath(); c.stroke();
    }
    c.restore();
  }

  function redraw(key) {
    var m = made[key];
    return m ? bakeProc(key + ':procedural', m[0], m[1], m[2], m[3], m[4]) : null;
  }

  global.ART = {
    SS: SS, bake: bake, bakeProc: bakeProc, blit: blit, redraw: redraw,
    /* the prop files: their names, and the key -> file mapping, so the bake
       tool and the checker ask for exactly what the game asks for */
    pngKey: pngKey, propVariants: function () { return PROP_VARIANTS.slice(); },
    setScale: function (s) { SCALE = s; }, scale: function () { return SCALE; },
    butt: butt, BUTT: BUTT,
    poop: poop, POOP: POOP,
    tp: tp, plunger: plunger, plungerShot: plungerShot, toilet: toilet,
    umbrella: umbrella, splat: splat, fly: fly, puff: puff, stink: stink
  };
})(typeof window !== 'undefined' ? window : globalThis);
