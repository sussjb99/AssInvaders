/* =====================================================================
   ASS INVADERS — SKIN (realism pass, prototype)
   GPL-3.0-only — SPDX: GPL-3.0-only, full text in LICENSE.txt
   Copyright (C) 2026 sussjb99 — absolutely no warranty; see LICENSE.txt
   ---------------------------------------------------------------------
   The arse is no longer flat vector fills: this is a tiny software
   renderer. Each cheek is an ELLIPSOID (x/a)^2+(y/b)^2+(z/c)^2=1; the
   two front halves are unioned (front-most z wins), then a third thin
   ellipsoid is SUBTRACTED down the middle to carve the gluteal cleft,
   plus two small dimples at the top of the crease (the sacral dimples).
   The carve is deeper toward the bottom, so near the bottom edge it
   bites through the surface and the silhouette genuinely splits into two
   cheeks — same read as before, but now with real volume.

   Per pixel we get a height z(x,y), so normals come from central
   differences, and lighting is: cool ambient + wrapped key light
   (soft terminator) + a warm subsurface term at the terminator +
   Fresnel rim + a broad skin sheen lobe and a tighter specular lobe +
   ambient occlusion inside the cleft + two-octave skin mottling.

   Baked once per (kind, frame) at SS x supersampling, so the game just
   blits a bitmap. No external images.
   ===================================================================== */
(function (global) {
  'use strict';

  var SS = 2;                      // supersample factor
  var cache = {};
  var clamp = function (v, a, b) { return v < a ? a : (v > b ? b : v); };
  var mix = function (a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; };

  /* deterministic value noise, two octaves — skin mottling and pores */
  function hash(x, y, s) {
    var n = x * 374761393 + y * 668265263 + s * 144269504;
    n = (n ^ (n >> 13)) * 1274126177;
    return ((n ^ (n >> 16)) >>> 0) / 4294967295;
  }
  function vnoise(x, y, s) {
    var xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    var u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    var a = hash(xi, yi, s), b = hash(xi + 1, yi, s);
    var c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
  }
  function fbm(x, y, s) {
    return vnoise(x, y, s) * 0.6 + vnoise(x * 2.7, y * 2.7, s + 11) * 0.4;
  }

  /* light: from the upper-left, slightly in front (y grows downward) */
  var L = (function () {
    var v = [-0.46, -0.60, 0.65], m = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
    return [v[0] / m, v[1] / m, v[2] / m];
  })();

  var INK = '#22150c';

  var SPEC = {
    peach: { w: 106, h: 96, seed: 3, leaf: 1, sex: 'f',
      skin: { lo: [96, 40, 24], mid: [216, 124, 66], hi: [255, 214, 158] },
      key: [1.10, 1.02, 0.92], amb: [0.30, 0.30, 0.36], sss: [0.62, 0.16, 0.05],
      sheen: 0.16, gloss: 0.30, rot: 0.20 },
    gum: { w: 110, h: 100, seed: 7, sex: 'f',
      skin: { lo: [112, 30, 56], mid: [236, 118, 152], hi: [255, 216, 232] },
      key: [1.06, 1.00, 1.00], amb: [0.32, 0.30, 0.36], sss: [0.72, 0.10, 0.22],
      sheen: 0.22, gloss: 0.55, rot: 0.19 },
    ruddy: { w: 112, h: 102, seed: 11, sex: 'm', freckles: 26, tanline: 1, blush: 1,
      skin: { lo: [92, 44, 22], mid: [206, 132, 84], hi: [252, 218, 176] },
      key: [1.12, 1.00, 0.88], amb: [0.29, 0.30, 0.35], sss: [0.70, 0.18, 0.06],
      sheen: 0.14, gloss: 0.26, rot: 0.21 },
    trucker: { w: 112, h: 102, seed: 5, sex: 'm', denim: 1, blush: 1,
      skin: { lo: [98, 60, 38], mid: [222, 168, 126], hi: [255, 232, 204] },
      key: [1.06, 1.00, 0.94], amb: [0.30, 0.31, 0.36], sss: [0.55, 0.16, 0.06],
      sheen: 0.13, gloss: 0.22, rot: 0.22 },
    boss: { w: 240, h: 196, seed: 17, sex: 'f', shades: 1, hat: 1, blush: 1, wings: 1, body: 0.66,
      skin: { lo: [100, 62, 40], mid: [228, 172, 130], hi: [255, 234, 208] },
      key: [1.04, 0.99, 0.94], amb: [0.31, 0.32, 0.37], sss: [0.55, 0.16, 0.06],
      sheen: 0.12, gloss: 0.20, rot: 0.23 }
  };

  /* geometry of one frame. frame 0 = clenched, frame 1 = spread
     ------------------------------------------------------------------
     Two tilted ellipsoids alone read as "a pair of eggs", which is why the
     arses did not read as arses. What actually identifies a buttock from
     behind is three things, and all three are here now:
       - the HIP: one mass across the top, because the body does not split
         at the waistline, it splits lower down;
       - the THIGHS: two tapering masses below, which turn a blob into a body
         and give the silhouette a notch at the bottom centre;
       - the GLUTEAL FOLD: the crescent crease where each cheek meets its
         thigh, deeper toward the outside. That line is the giveaway.
     The cheeks themselves flare outward and are widest at the lower-outer
     corner rather than at the middle. */
  /* Plumper, and sexed.
     "Much more plump" is a different body to fit, not the same body with more
     shading: the cheeks carry more fat, so they are wider AND taller, the hip
     mass is broader, the thighs thicker, and the waist clip gentler. Which
     means the reference profile the fit is measured against changes too - see
     PLUMP in tools/arse-fit.mjs - and the fit is re-measured, not assumed.
     What male and female differ in from behind, at cartoon scale, is the
     pelvis: a female hip is broader and the thigh angles IN to a narrower knee
     (the wider Q angle), the soft line under the cheek is buried in fat and
     the sacral dimples are shallow. A male hip is narrower, the thigh more
     vertical and more muscular, the fold a real groove, the dimples and the
     crease over the sacrum harder. */
  function geom(w, h, frame, rot, sex) {
    var sp = frame === 2 ? 0.62 : frame;          /* straining: squeezed, spread */
    var r = rot || 0.21;
    var fem = sex !== 'm';

    /* The contour, not the shading, is what reads as a body at 70 px, so the
       masses are set to a width profile taken from a standing rear view: a
       waist already 56% wide where the crop cuts it, flaring to the widest
       point a little above the middle, then a long curve in under the cheek to
       a thigh that is barely half as wide as the hip. Run tools/arse-fit.mjs
       to see the drawn profile against that target. */
    /* the hip mass sits LOWER on a female body - the widest point is the
       greater trochanter, not the iliac crest - so the silhouette itself
       differs, not just the face painted on it */
    var hip = { x: w / 2, y: h * (fem ? 0.315 : 0.272),
                a: w * (fem ? 0.462 : 0.438), b: h * 0.372, c: h * 0.158, ang: 0 };

    var a = w * (0.302 + 0.020 * sp);           // cheek half-width: fuller
    var b = h * ((fem ? 0.442 : 0.424) - 0.018 * sp);   // and taller: the cheek
    var off = a * ((fem ? 0.692 : 0.640) + 0.10 * sp);   // wider-set hips on the
    var cy = h * (fem ? 0.440 : 0.416);         // the fold, then rounds away
    var cz = h * (0.215 + 0.012 * sp);          // more fat, more projection
    var cheeks = [
      { x: w / 2 - off, y: cy - h * 0.014, a: a * 1.06, b: b * 1.03, c: cz * 1.02, ang: -r },
      { x: w / 2 + off, y: cy + h * 0.014, a: a * 0.97, b: b * 0.99, c: cz * 0.99, ang: r }
    ];

    /* the thigh: narrower than the cheek and tapering, so the bottom edge is
       two limbs rather than a hem. Its centre sits far enough out that the
       inner edges leave the leg gap on their own, and it is tilted so the
       knees come BACK together - legs splaying outward at the hem is the one
       thing that instantly reads as fake. */
    var thighs = fem
      ? [{ x: w / 2 - w * 0.188, y: h * 0.852, a: w * 0.134, b: h * 0.300, c: h * 0.104, ang: -0.075 },
         { x: w / 2 + w * 0.188, y: h * 0.852, a: w * 0.130, b: h * 0.300, c: h * 0.100, ang: 0.075 }]
      : [{ x: w / 2 - w * 0.170, y: h * 0.845, a: w * 0.138, b: h * 0.318, c: h * 0.108, ang: -0.030 },
         { x: w / 2 + w * 0.170, y: h * 0.845, a: w * 0.134, b: h * 0.318, c: h * 0.104, ang: 0.030 }];

    /* the cleft: closed over the sacrum at the top, deepest in the middle,
       opening out again under the cheeks */
    var cleft = { x: w / 2, y: h * 0.52, a: w * (0.046 + 0.016 * sp),
                  b: h * 0.460, c: h * (fem ? 0.205 : 0.242), k0: 0.50, k1: 1.30 };

    /* the gluteal fold, one crescent per side, deeper at the outer third.
       Kept shallow: it is a soft line of shadow on a real body, not a gouge. */
    var fold = fem
      ? [{ x: w / 2 - off * 0.74, y: h * 0.708, a: w * 0.198, b: h * 0.038, c: h * 0.048, k: 0.40, ang: -0.13 },
         { x: w / 2 + off * 0.74, y: h * 0.708, a: w * 0.190, b: h * 0.036, c: h * 0.046, k: 0.36, ang: 0.13 }]
      : [{ x: w / 2 - off * 0.74, y: h * 0.698, a: w * 0.190, b: h * 0.042, c: h * 0.082, k: 0.66, ang: -0.13 },
         { x: w / 2 + off * 0.74, y: h * 0.698, a: w * 0.182, b: h * 0.040, c: h * 0.078, k: 0.62, ang: 0.13 }];

    /* sacral dimples either side of the top of the crease */
    var dim = [
      { x: w / 2 - w * 0.055, y: cy - h * 0.28, a: w * 0.035, b: h * 0.045,
        c: h * (fem ? 0.070 : 0.124), k: fem ? 0.36 : 0.58 },
      { x: w / 2 + w * 0.055, y: cy - h * 0.28, a: w * 0.035, b: h * 0.045,
        c: h * (fem ? 0.070 : 0.124), k: fem ? 0.36 : 0.58 }
    ];

    /* where the legs part: subtracted from the SILHOUETTE, not just the height,
       so the bottom edge shows two limbs instead of one flat hem */
    /* where the legs part. On a heavier body the thighs almost touch just under
       the fold and the gap opens as it goes down, so the subtractor is centred
       BELOW the hem with a short half-height: wide at the knee, nearly closed
       at the top. */
    var gap = { x: w / 2, y: h * (fem ? 1.02 : 1.01), a: w * (0.066 + 0.008 * sp), b: h * 0.300, c: h * 0.30 };

    /* the waist: one mass cannot be narrow on top and wide at the hip at the
       same time - a convex blob flares too early. So the upper corners are
       CLIPPED, the same trick the leg gap uses, which is what gives a back its
       pinch under the ribs and makes the hip read as a flare rather than as a
       rectangle. */
    var cinch = fem
      ? [{ x: w * 1.030, y: -h * 0.10, a: w * 0.212, b: h * 0.352, c: h * 0.30 },
         { x: -w * 0.030, y: -h * 0.10, a: w * 0.212, b: h * 0.352, c: h * 0.30 }]
      : [{ x: w * 1.020, y: -h * 0.10, a: w * 0.198, b: h * 0.340, c: h * 0.30 },
         { x: -w * 0.020, y: -h * 0.10, a: w * 0.198, b: h * 0.340, c: h * 0.30 }];

    return { hip: hip, cheeks: cheeks, thighs: thighs, cleft: cleft, fold: fold,
           dim: dim, gap: gap, cinch: cinch, w: w, h: h, cy: cy, b: b, a: a, off: off };
  }

  /* front half of an ellipsoid: 0 outside, c on the centre line */
  function ell(e, x, y) {
    var dx = x - e.x, dy = y - e.y;
    if (e.ang) {
      var c = Math.cos(e.ang), s = Math.sin(e.ang);
      var t = dx * c + dy * s; dy = -dx * s + dy * c; dx = t;
    }
    var u = dx / e.a, v = dy / e.b, q = u * u + v * v;
    if (q >= 1) return { z: 0, q: q };
    return { z: e.c * Math.sqrt(1 - q), q: q };
  }

  /* the union of two heights, rounded: a body is ONE surface, so where the
     hip, the cheek and the thigh meet there must not be a step. A hard max
     gives a shelf, and a shelf gives a black band in the normals. */
  function smax(a, b, k) {
    if (k <= 0) return Math.max(a, b);
    var d = k - Math.abs(a - b);
    if (d <= 0) return Math.max(a, b);
    return Math.max(a, b) + d * d / (k * 4);
  }

  function field(G, x, y) {
    var cover = 2, k = G.h * 0.055;
    var hp = ell(G.hip, x, y);
    var z = hp.z;
    if (hp.q < cover) cover = hp.q;
    for (var i = 0; i < G.cheeks.length; i++) {
      var e = ell(G.cheeks[i], x, y);
      z = smax(z, e.z, k);
      if (e.q < cover) cover = e.q;
    }
    for (var t = 0; t < G.thighs.length; t++) {
      var th = ell(G.thighs[t], x, y);
      z = smax(z, th.z, k);
      if (th.q < cover) cover = th.q;
    }
    /* the legs part: this one is subtracted from the SILHOUETTE. cover > 1 means
       no pixel at all, and because the coverage ramp is softer than the shape
       the cut has a soft edge rather than a sawline */
    var gp = ell(G.gap, x, y);
    if (gp.z > 0) cover = Math.max(cover, 1 + (1 - gp.q) * 0.9);
    for (var q = 0; q < G.cinch.length; q++) {
      var cc = ell(G.cinch[q], x, y);
      if (cc.z > 0) cover = Math.max(cover, 1 + (1 - cc.q) * 0.9);
    }

    var carve = 0;
    var c = ell(G.cleft, x, y);
    if (c.z > 0) {
      /* deepest in the middle of the cheek, opening up underneath it, and
         closed over the sacrum at the very top */
      var t0 = clamp((y - (G.cy - G.b)) / (2 * G.b), 0, 1);
      var k2 = G.cleft.k0 + (G.cleft.k1 - G.cleft.k0) * t0 * t0;
      if (y < G.cy - G.b * 0.55) k2 *= 0.45;
      carve = k2 * c.z;
      z -= carve;
    }
    /* the gluteal fold: shallow, crescent, and it darkens as it goes */
    for (var f = 0; f < G.fold.length; f++) {
      var fo = ell(G.fold[f], x, y);
      if (fo.z > 0) { z -= fo.z * fo.k; carve += fo.z * fo.k * 0.8; }
    }
    for (var d = 0; d < G.dim.length; d++) {
      var m = ell(G.dim[d], x, y);
      if (m.z > 0) { z -= m.z * m.k; carve += m.z * m.k * 0.6; }
    }
    return { z: Math.max(0, z), cover: cover, carve: carve };
  }

  /* freckle field: a scattered set of soft dots over the cheeks */
  function freckleAt(G, x, y, n) {
    if (!n) return 0;
    var acc = 0;
    for (var i = 0; i < n; i++) {
      var a = hash(i, 1, 91) * Math.PI * 2;
      var rr = Math.sqrt(hash(i, 2, 91));
      var side = i % 2 ? 1 : -1;
      var fx = G.w / 2 + side * (G.off + G.a * 0.55 * rr * Math.cos(a));
      var fy = G.cy + G.b * 0.75 * rr * Math.sin(a);
      var rad = G.w * (0.008 + 0.010 * hash(i, 3, 91));
      var d = Math.hypot(x - fx, y - fy);
      if (d < rad * 2.2) acc += Math.max(0, 1 - d / (rad * 2.2));
    }
    return Math.min(1, acc) * 0.5;
  }

  /* ------------------------------------------------- baked art first */
  /* tools/bake-sprites.mjs writes these PNGs; tools/bundle.py either inlines
     them (ship) or leaves them as files you can open and overwrite (dev). If a
     PNG is there, it wins: that is the file under review, and shading it again
     would quietly ignore an edit. If it is missing, the renderer below draws
     the arse from the height field, so an absent asset is a fallback and not a
     hole - the same deal the audio engine makes with the nine recordings. */
  var FRAMES = [0, 1, 2];                  /* 0 clenched, 1 spread, 2 straining */
  function pngKey(kind, frame) { return 'sprites/' + kind + '-f' + frame + '.png'; }
  if (global.ASSETS) {
    Object.keys(SPEC).forEach(function (kind) {
      FRAMES.forEach(function (f) { global.ASSETS.image(pngKey(kind, f)); });
    });
  }

  /* the hit flash is not a second piece of art, it is this body with a wash on
     it, which is why only the body is ever written to disk */
  function withFlash(cv) {
    var fcv = document.createElement('canvas');
    fcv.width = cv.width; fcv.height = cv.height;
    var f = fcv.getContext('2d');
    f.drawImage(cv, 0, 0);
    f.globalCompositeOperation = 'source-atop';
    f.fillStyle = 'rgba(255, 250, 235, 0.88)';
    f.fillRect(0, 0, cv.width, cv.height);
    f.globalCompositeOperation = 'source-over';
    return fcv;
  }

  /* A PNG at whatever size the file happens to be, fitted to the canvas this
     kind would have been rendered at. That is deliberate: it means a master you
     painted at 4x, or a hand edit that changed the canvas size, still lands at
     the exact size the game blits, instead of being clipped or offset. */
  function fromPng(im, S) {
    var W = S.w * SS, H = S.h * SS;
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(im, 0, 0, W, H);
    return { cv: cv, flashCv: withFlash(cv), w: S.w, h: S.h, pad: 0, ow: 0 };
  }

  /* ---------------------------------------------------- the renderer */
  function render(kind, frame) {
    var key = 'skin:' + kind + ':' + frame;
    if (cache[key]) return cache[key];
    var im = global.ASSETS ? global.ASSETS.peek(pngKey(kind, frame)) : null;
    /* a file on disk wins; the height field is the fallback */
    cache[key] = im ? fromPng(im, SPEC[kind]) : renderShader(kind, frame);
    return cache[key];
  }

  /* The height-field path, kept deliberately reachable. It is what draws the
     cast when a PNG is missing, and what bake-sprites --check compares the
     files against - if the check went through render() it would be comparing a
     PNG to itself and proving nothing. */
  function renderShader(kind, frame) {
    var key = 'shader:' + kind + ':' + frame;
    if (cache[key]) return cache[key];
    var S = SPEC[kind]; S.name = kind;
    /* BIG BERHA is a body inside a box of wings: the body keeps its own
       proportions at 66% of the sprite, and the paper wings fill the rest.
       Everything else draws at scale 1 with no margin. */
    var bs = S.body || 1, bx = S.w * bs, by = S.h * bs;
    var ox = (S.w - bx) / 2, oy = (S.h - by) / 2;
    var G = geom(bx, by, frame, S.rot, S.sex);
    var W = S.w * SS, H = S.h * SS;
    var cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    var ctx = cv.getContext('2d');
    var img = ctx.createImageData(W, H);
    var px = img.data;

    /* pass 1: height + coverage */
    var zs = new Float32Array(W * H), cov = new Float32Array(W * H), car = new Float32Array(W * H);
    for (var py = 0; py < H; py++) {
      for (var pxi = 0; pxi < W; pxi++) {
        var f = field(G, (pxi + 0.5) / SS - ox, (py + 0.5) / SS - oy);
        var i0 = py * W + pxi;
        zs[i0] = f.z; car[i0] = f.carve;
        cov[i0] = clamp((1 - f.cover) * 2.2 * SS + 0.5, 0, 1);
      }
    }

    /* pass 2: normals from central differences, then shade */
    var skin = S.skin, inv = 1 / SS;
    for (var y = 0; y < H; y++) {
      for (var x = 0; x < W; x++) {
        var i = y * W + x;
        if (cov[i] <= 0.01) continue;
        var zl = zs[y * W + Math.max(0, x - 1)], zr = zs[y * W + Math.min(W - 1, x + 1)];
        var zt = zs[Math.max(0, y - 1) * W + x], zb = zs[Math.min(H - 1, y + 1) * W + x];
        var gx = -(zr - zl) * 0.5 * inv, gy = -(zb - zt) * 0.5 * inv;
        /* skin micro-relief: perturb the normal with the noise gradient */
        var lx = x / SS - ox, ly = y / SS - oy;
        var nA = fbm(lx * 0.9, ly * 0.9, S.seed), nB = fbm(lx * 0.9 + 1, ly * 0.9, S.seed);
        gx += (nB - nA) * 0.035;
        var nlen = Math.sqrt(gx * gx + gy * gy + 1);
        var nx = gx / nlen, ny = gy / nlen, nz = 1 / nlen;

        var nd = nx * L[0] + ny * L[1] + nz * L[2];
        var wrapv = 0.52;
        var diff = clamp((nd + wrapv) / (1 + wrapv), 0, 1);

        /* ---- the cutout pass. The Python animations are PAPER: three flat
           colours with hard edges between them, an ink outline, and ink
           hatching where a painter would put a shadow. No gradient, no gloss,
           no soft terminator - hard steps, because a hard step is legible at
           100 px and a gradient is not. The lighting maths still decides WHERE
           the steps fall, so the fitted contour still does the work. */
        var band = diff > 0.845 ? 2 : (diff > 0.685 ? 1 : 0);   /* three flat tones */
        var base = band === 2 ? skin.hi : (band === 1 ? skin.mid : skin.lo);
        var ink = [34, 20, 12];
        /* warm subsurface terminator band & crisp sky-contrast rim light */
        var sssBand = (diff > 0.635 && diff <= 0.705) ? 0.22 : 0;
        var rimLight = (nz < 0.42 && nd > -0.15) ? clamp((0.42 - nz) * 1.4, 0, 0.35) : 0;

        /* ink where the crease is cut, and all the way round the silhouette: a
           paper cutout IS its outline, which is what the photoreal version
           lacked */
        var crease = clamp(car[i] / (G.w * 0.16), 0, 1);
        crease = crease * crease * (3 - 2 * crease);           /* thin ink core */
        var rimv = clamp((0.97 - cov[i]) / 0.30, 0, 1);        /* a chunky cut outline */
        var inking = Math.max(crease, rimv);

        /* hatching in the darkest band: parallel cut lines, the way a paper
           shape is shaded with a pen rather than painted */
        var hatch = 0;
        if (band === 0 && crease < 0.3) {
          var hline = (x * 0.62 + y * 1.0) / SS;
          hatch = (hline % 7.0) < 2.4 ? 0.30 : 0;
        }
        var mott = 0.97 + fbm(lx * 0.18, ly * 0.18, S.seed + 3) * 0.06;   /* paper grain */

        var wash = clamp(inking * 0.88 + hatch, 0, 1);
        var col = mix(base, ink, wash);
        var r = col[0] * mott + sssBand * S.sss[0] * 110 + rimLight * 95;
        var g = col[1] * mott + sssBand * S.sss[1] * 85 + rimLight * 85;
        var b = col[2] * mott + sssBand * S.sss[2] * 70 + rimLight * 75;

        if (S.freckles) {
          var fr = freckleAt(G, lx, ly, S.freckles);
          r -= fr * 46; g -= fr * 40; b -= fr * 30;
        }
        if (S.tanline) {                       /* he skipped the SPF */
          var edge = S.h * (0.60 + 0.05 * Math.sin(lx / S.w * Math.PI));
          if (ly > edge) { r = r * 0.72 + 62; g = g * 0.72 + 58; b = b * 0.72 + 50; }
        }
        if (S.blush) {                         /* flushed, from the marching */
          var bx1 = G.w / 2 - G.off - G.a * 0.35, bx2 = G.w / 2 + G.off + G.a * 0.35;
          var by = G.cy + G.b * 0.30;
          var db = Math.min(Math.hypot(lx - bx1, (ly - by) * 0.8), Math.hypot(lx - bx2, (ly - by) * 0.8));
          var bm = clamp(1 - db / (G.a * 0.75), 0, 1) * (0.16 + 0.5 * (1 - diff));
          r += bm * 58; g -= bm * 8; b -= bm * 4;
        }

        var o = i * 4;
        px[o] = clamp(r, 0, 255); px[o + 1] = clamp(g, 0, 255);
        px[o + 2] = clamp(b, 0, 255); px[o + 3] = cov[i] * 255;
      }
    }
    var bodyCv = document.createElement('canvas');
    bodyCv.width = W; bodyCv.height = H;
    bodyCv.getContext('2d').putImageData(img, 0, 0);

    /* wings go UNDER the body - a paper cutout is layered, and putImageData
       replaces pixels instead of blending, so the body needs its own layer */
    if (S.wings) {
      ctx.setTransform(SS, 0, 0, SS, ox * SS, oy * SS);
      drawWings(ctx, G, S);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    ctx.drawImage(bodyCv, 0, 0);

    /* props painted on top of the flat skin */
    ctx.setTransform(SS, 0, 0, SS, ox * SS, oy * SS);
    if (S.denim) drawDenim(ctx, G);
    if (S.leaf) drawLeaf(ctx, G);
    drawFace(ctx, G, S, frame);
    if (S.hat) drawHat(ctx, G);
    if (S.shades) drawShades(ctx, G);
    /* nothing - denim especially - may fill the space between the legs */
    ctx.globalCompositeOperation = 'destination-out';
    var cuts = [G.gap].concat(G.cinch);
    for (var q2 = 0; q2 < cuts.length; q2++) {
      ctx.beginPath();
      ctx.ellipse(cuts[q2].x, cuts[q2].y, cuts[q2].a, cuts[q2].b, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    var flashCv = withFlash(cv);

    var spr = { cv: cv, flashCv: flashCv, w: S.w, h: S.h, pad: 0, ow: 0 };
    cache[key] = spr;
    return spr;
  }

  /* ------------------------------------------------------- the props */
  function drawLeaf(c, G) {
    var w = G.w, h = G.h, x = G.w / 2 + w * 0.05, y = G.cy - G.b * 0.94;
    c.save();
    c.fillStyle = '#6d4426';
    c.beginPath();
    c.roundRect(x - w * 0.014, y - h * 0.02, w * 0.028, h * 0.11, w * 0.012);
    c.fill();
    var lg = c.createLinearGradient(x, y - h * 0.06, x + w * 0.16, y);
    lg.addColorStop(0, '#5cc25a'); lg.addColorStop(0.6, '#2f8f38'); lg.addColorStop(1, '#1f6b2a');
    c.fillStyle = lg;
    c.beginPath();
    c.moveTo(x + w * 0.01, y - h * 0.01);
    c.quadraticCurveTo(x + w * 0.10, y - h * 0.10, x + w * 0.17, y - h * 0.05);
    c.quadraticCurveTo(x + w * 0.11, y + h * 0.02, x + w * 0.01, y - h * 0.01);
    c.closePath(); c.fill();
    c.strokeStyle = 'rgba(210,255,200,0.4)'; c.lineWidth = Math.max(0.8, w * 0.010);
    c.beginPath(); c.moveTo(x + w * 0.02, y - h * 0.02); c.lineTo(x + w * 0.15, y - h * 0.055); c.stroke();
    c.restore();
  }

  /* Paper wings, cut from one sheet: a scalloped outline, a flat fill and two
     ink ribs. They exist because the Python arses fly, and a flying arse with
     no wings is just a arse. Drawn flat, with an ink edge, like everything
     else in this game. */
  function drawWings(c, G, S) {
    var w = G.w, h = G.h, ink = '#22150c';
    for (var side = -1; side <= 1; side += 2) {
      var x0 = w / 2 + side * w * 0.30, y0 = h * 0.34;      /* where it meets the body */
      var spread = w * 0.62, lift = h * 0.52;
      c.beginPath();
      c.moveTo(x0, y0);
      /* the leading edge sweeps out and up */
      c.quadraticCurveTo(x0 + side * spread * 0.55, y0 - lift * 0.75,
                         x0 + side * spread, y0 - lift * 0.18);
      /* the trailing edge comes back in scallops: four cut feathers */
      for (var f = 0; f < 4; f++) {
        var t0 = 1 - f / 4, t1 = 1 - (f + 1) / 4;
        var ax = x0 + side * spread * t0, ay = y0 - lift * 0.18 + lift * 0.30 * t0;
        var bx2 = x0 + side * spread * t1, by2 = y0 - lift * 0.18 + lift * 0.30 * t1;
        c.quadraticCurveTo(ax - side * spread * 0.04, ay + lift * 0.30, bx2, by2);
      }
      c.quadraticCurveTo(x0 + side * w * 0.10, y0 + h * 0.10, x0, y0);
      c.closePath();
      c.fillStyle = side < 0 ? '#efe7d6' : '#e2d8c4';
      c.fill();
      c.strokeStyle = ink; c.lineWidth = Math.max(1.2, w * 0.014); c.stroke();
      /* two ink ribs, cut not painted */
      c.lineWidth = Math.max(0.8, w * 0.008);
      for (var rb = 1; rb <= 2; rb++) {
        c.beginPath();
        c.moveTo(x0 + side * w * 0.04, y0 - h * 0.02);
        c.quadraticCurveTo(x0 + side * spread * (0.30 + rb * 0.14), y0 - lift * (0.34 - rb * 0.10),
                           x0 + side * spread * (0.22 + rb * 0.20), y0 + lift * (0.06 * rb));
        c.stroke();
      }
    }
  }

  /* ------------------------------------------------------------- the face
     A novelty butt-head mask - the one where the whole rear IS a head - is the
     cheapest possible read, and it works because it uses what is already there:
     the two cheeks are the eye fields, the gluteal cleft is the bridge of the
     nose, and the mouth sits at the bottom of the cleft, straddling it. Nothing
     here is bolted on; the anatomy already had a centre line and two lobes.

     Cutout rules apply: flat paper white, ink outline, ink brows. And on the
     spread frame every eye on the wall squeezes shut, so the march beat reads
     as a blink across 24 arses at once. */
  var FACE = {
    peach:   { brow: 'arched', mouth: 'lips',  stare: 0.30, lash: 3 },
    gum:     { brow: 'arched', mouth: 'full',  stare: 0.30, lash: 3 },
    ruddy:   { brow: 'flat',   mouth: 'grin',  stare: 0.34, stubble: 1 },
    trucker: { brow: 'heavy',  mouth: 'grit',  stare: 0.30, stubble: 1 },
    boss:    { brow: 'arched', mouth: 'gape',  stare: 0.40, lash: 4 }
  };

  function drawFace(c, G, S, frame) {
    var f = FACE[S.name] || FACE.peach;
    var w = G.w, h = G.h, ink = INK;
    var lw = Math.max(1, w * 0.017);
    /* the eyes sit on the widest part of each cheek, low enough that the
       trucker's shorts can stop above them - an eye drawn across a waistband
       is the one thing that would break the read */
    var ex = G.off * 0.85, ey = G.cy + G.b * 0.02;     /* on each cheek */
    var rx = G.a * 0.355, ry = G.a * 0.375;      /* bigger eyes on a fatter face */
    var shut = frame > 0.5;                      /* blinking on the beat, or straining */
    var strain = frame === 2;
    var fem = S.sex !== 'm';

    for (var side = -1; side <= 1; side += 2) {
      var cx = w / 2 + side * ex;
      if (!shut) {
        c.beginPath();
        c.ellipse(cx, ey, rx, ry, 0, 0, Math.PI * 2);
        c.fillStyle = '#f6f1e2'; c.fill();
        c.strokeStyle = ink; c.lineWidth = lw; c.stroke();
        /* the pupil is off the light and towards the floor: every one of them
           is looking for the toilet */
        c.beginPath();
        c.ellipse(cx, ey + ry * f.stare, rx * 0.42, ry * 0.46, 0, 0, Math.PI * 2);
        c.fillStyle = ink; c.fill();
      } else {
        /* squeezed shut. Blinking is a soft curve; STRAINING is a hard,
         downward-snuggered squint with crow's feet at the outer corner, and
         it is the face of something that is actively pushing. */
        c.beginPath();
        c.moveTo(cx - rx, ey + (strain ? ry * 0.18 : 0));
        c.quadraticCurveTo(cx, ey + ry * (strain ? 1.15 : 0.95), cx + rx, ey + (strain ? ry * 0.18 : 0));
        c.strokeStyle = ink; c.lineWidth = lw * (strain ? 1.9 : 1.5); c.lineCap = 'round';
        c.stroke();
        if (strain) {
          for (var cf = 0; cf < 3; cf++) {
            var ox2 = cx + side * rx * 1.02, oy2 = ey - ry * (0.30 + cf * 0.34);
            c.beginPath(); c.moveTo(ox2, oy2 + ry * 0.18);
            c.lineTo(ox2 + side * rx * 0.42, oy2 - ry * 0.10 * (cf + 1));
            c.lineWidth = lw * 1.1; c.stroke();
          }
          /* flying cartoon sweat bead on outer cheek */
          var sx = cx + side * rx * 1.38, sy = ey - ry * 0.85;
          c.fillStyle = '#bfe9ff';
          c.beginPath();
          c.moveTo(sx, sy - ry * 0.32);
          c.quadraticCurveTo(sx + side * rx * 0.24, sy + ry * 0.12, sx, sy + ry * 0.26);
          c.quadraticCurveTo(sx - side * rx * 0.24, sy + ry * 0.12, sx, sy - ry * 0.32);
          c.closePath(); c.fill();
          c.strokeStyle = ink; c.lineWidth = lw * 0.85; c.stroke();
        }
        c.lineCap = 'butt';
      }
      if (f.lash && !shut) {                 /* lashes: cut strokes, and long
         enough to SEE at 112 px - they clear the eye's edge by most of the
         eye's own height, which is what makes them read as a female face
         rather than as noise on the cheek */
        c.lineWidth = lw * 1.15; c.lineCap = 'round';
        for (var ls = 0; ls < f.lash; ls++) {
          var t = (ls + 1) / (f.lash + 1);
          var ax = cx + rx * (0.42 + t * 0.66) * side;
          var ay = ey - ry * (0.78 + 0.14 * Math.cos((t - 0.5) * 2.2));
          c.beginPath(); c.moveTo(ax, ay + ry * 0.10);
          c.lineTo(ax + side * rx * 0.34, ay - ry * 0.92); c.stroke();
        }
        c.lineCap = 'butt';
      }
      /* brows do more for character at 100 px than eyes do */
      var bx0 = cx - rx * 1.05, bx1 = cx + rx * 1.05,
          byy = ey - ry * (shut ? 0.72 : (fem ? 1.00 : 1.05));   /* female brow in close,
         and the male brow runs FLATTER: a bowed heavy brow climbs into the band
         where the lashes live, and then the two cues cannot be told apart */
      var tilt = strain ? 0.42 * side          /* straining: brows down and IN */
                       : (f.brow === 'heavy' ? -0.26 * side : 0);
      c.beginPath();
      c.moveTo(bx0, byy + tilt * rx);
      c.quadraticCurveTo(cx, byy - ry * (f.brow === 'arched' ? 0.42 : (strain ? -0.10 : 0.02)),
                         bx1, byy - tilt * rx);
      c.strokeStyle = ink;
      c.lineWidth = lw * (strain ? 2.1 : (fem ? 1.05 : 1.9));   /* male brows are thicker */
      c.lineCap = 'round'; c.stroke(); c.lineCap = 'butt';
    }

    /* the nose rides the cleft, and the mouth straddles the bottom of it */
    var nx = w / 2, ny = G.cy + G.b * 0.34;
    c.beginPath();
    c.moveTo(nx - w * 0.045, ny - h * 0.05);
    c.quadraticCurveTo(nx, ny - h * 0.075, nx + w * 0.045, ny - h * 0.05);
    c.quadraticCurveTo(nx + w * 0.055, ny + h * 0.03, nx, ny + h * 0.045);
    c.quadraticCurveTo(nx - w * 0.055, ny + h * 0.03, nx - w * 0.045, ny - h * 0.05);
    c.closePath();
    c.fillStyle = 'rgba(120,52,26,0.42)'; c.fill();
    c.strokeStyle = ink; c.lineWidth = lw * 0.85; c.stroke();
    c.fillStyle = ink;
    c.beginPath(); c.ellipse(nx - w * 0.028, ny + h * 0.022, w * 0.012, w * 0.008, 0, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.ellipse(nx + w * 0.028, ny + h * 0.022, w * 0.012, w * 0.008, 0, 0, Math.PI * 2); c.fill();

    var my = G.cy + G.b * 0.66, mw = G.a * 0.82, mh = h * 0.055;
    /* a five o'clock shadow, cut as stipple: what it does is make the lower
       half of the face heavier, which also makes the cheek above it read as
       fuller */
    if (f.stubble) {
      /* a flat wash first, then the stipple over it: dots alone covered 4% of
         the region and the "shadow" measured as a 6-point change in tone, which
         is nothing. A cutout shadow is a FLAT BAND, and then it has texture. */
      c.save();
      c.beginPath();
      c.ellipse(nx, my + h * 0.10, G.a * 0.86, h * 0.24, 0, 0, Math.PI * 2);
      c.closePath();
      c.fillStyle = 'rgba(58,32,16,0.26)'; c.fill();
      c.restore();
      c.fillStyle = 'rgba(34,21,12,0.55)';
      for (var st = 0; st < 420; st++) {
        var sa = -0.18 + (st / 420) * Math.PI * 1.36 * (1 + (st % 7) * 0.02);
        var rr = 0.80 + hash(st, S.seed, 3) * 0.34;
        var sxx = nx + Math.cos(sa) * G.a * 0.92 * rr;
        var syy = my + Math.sin(sa) * h * 0.30 * rr;
        if (Math.abs(sxx - nx) < G.a * 0.16 && syy < my + h * 0.06) continue;
        c.fillRect(sxx, syy, Math.max(0.7, w * 0.008), Math.max(0.7, w * 0.008));
      }
    }

    c.beginPath();
    if (strain) {                    /* clenched: the teeth are doing the work,
         so the mouth is the widest, hardest thing on the straining face */
      c.moveTo(nx - mw * 0.80, my - mh * 1.00); c.lineTo(nx + mw * 0.80, my - mh * 1.00);
      c.lineTo(nx + mw * 0.72, my + mh * 1.05); c.lineTo(nx - mw * 0.72, my + mh * 1.05);
      c.closePath();
    } else if (f.mouth === 'lips' || f.mouth === 'full') {
      /* lips: an upper curve with a dip and a fuller lower one */
      c.moveTo(nx - mw * 0.58, my);
      c.quadraticCurveTo(nx - mw * 0.30, my - mh * (f.mouth === 'lips' ? 1.05 : 0.85),
                         nx, my - mh * 0.35);
      c.quadraticCurveTo(nx + mw * 0.30, my - mh * (f.mouth === 'lips' ? 1.05 : 0.85),
                         nx + mw * 0.58, my);
      c.quadraticCurveTo(nx + mw * 0.30, my + mh * (f.mouth === 'full' ? 1.75 : 1.45),
                         nx, my + mh * (f.mouth === 'full' ? 1.9 : 1.55));
      c.quadraticCurveTo(nx - mw * 0.30, my + mh * (f.mouth === 'full' ? 1.75 : 1.45),
                         nx - mw * 0.58, my);
      c.closePath();
    } else if (f.mouth === 'o') {
      c.ellipse(nx, my, mw * 0.40, mh * 1.15, 0, 0, Math.PI * 2);
    } else if (f.mouth === 'gape') {
      c.ellipse(nx, my, mw * 0.62, mh * 1.7, 0, 0, Math.PI * 2);
    } else if (f.mouth === 'smirk') {
      c.moveTo(nx - mw * 0.55, my + mh * 0.10);
      c.quadraticCurveTo(nx - mw * 0.10, my - mh * 1.0, nx + mw * 0.60, my - mh * 0.35);
      c.quadraticCurveTo(nx + mw * 0.05, my + mh * 0.85, nx - mw * 0.55, my + mh * 0.10);
    } else {                                   /* grin / grit: a wide flat box */
      c.moveTo(nx - mw * 0.62, my - mh * 0.55);
      c.lineTo(nx + mw * 0.62, my - mh * 0.55);
      c.quadraticCurveTo(nx + mw * 0.55, my + mh * (f.mouth === 'grit' ? 0.55 : 1.25),
                         nx, my + mh * (f.mouth === 'grit' ? 0.6 : 1.4));
      c.quadraticCurveTo(nx - mw * 0.55, my + mh * (f.mouth === 'grit' ? 0.55 : 1.25),
                         nx - mw * 0.62, my - mh * 0.55);
      c.closePath();
    }
    c.fillStyle = ink; c.fill();
    if (f.mouth === 'lips' || f.mouth === 'full') {   /* a line through the lips */
      c.strokeStyle = 'rgba(120,30,40,0.55)'; c.lineWidth = lw * 0.7;
      c.beginPath(); c.moveTo(nx - mw * 0.52, my + mh * 0.10);
      c.quadraticCurveTo(nx, my + mh * 0.30, nx + mw * 0.52, my + mh * 0.10); c.stroke();
    }
    if (strain || f.mouth === 'grin' || f.mouth === 'grit' || f.mouth === 'gape') {
      /* clenched paper teeth, cut out of the mouth */
      c.fillStyle = '#f6f1e2';
      var tw = mw * 0.9, ty = my - mh * 0.42;
      c.fillRect(nx - tw * 0.5, ty, tw, mh * (strain ? 1.55 : (f.mouth === 'gape' ? 0.55 : 0.75)));
      c.fillStyle = ink;
      for (var t = 1; t < (strain ? 6 : 4); t++)
        c.fillRect(nx - tw * 0.5 + tw * t / (strain ? 6 : 4) - w * 0.006, ty, w * 0.012,
                   mh * (strain ? 1.55 : (f.mouth === 'gape' ? 0.55 : 0.75)));
    }
  }

  function drawDenim(c, G) {
    /* shorts cut high but not to the waist: the cheek has to stay visible or
       the whole point of the sprite is lost. Kept bright enough to read as
       denim rather than as a dark slab over the top of the body. */
    var w = G.w, top = G.h * 0.02, bh = G.h * 0.16;   /* high and short: the face
                                                        needs the room below */
    c.save();
    /* keep it inside the silhouette */
    c.beginPath();
    var parts = [G.hip].concat(G.cheeks, G.thighs);
    for (var i = 0; i < parts.length; i++) {
      var e = parts[i];
      c.moveTo(e.x + e.a, e.y);
      c.ellipse(e.x, e.y, e.a, e.b, e.ang, 0, Math.PI * 2);
    }
    c.clip();
    /* flat blue, one darker band, and an ink edge: paper, not painted denim */
    c.beginPath();
    c.moveTo(-4, top); c.lineTo(w + 4, top); c.lineTo(w + 4, top + bh);
    c.quadraticCurveTo(w / 2, top + bh + G.h * 0.06, -4, top + bh);
    c.closePath();
    c.fillStyle = '#4f7bb0'; c.fill();
    c.save(); c.clip();
    c.fillStyle = '#37597f';
    c.fillRect(-4, top + bh * 0.62, w + 8, bh);
    c.strokeStyle = '#9fc0e4'; c.lineWidth = Math.max(1, w * 0.020);
    c.beginPath(); c.moveTo(-4, top + 2); c.lineTo(w + 4, top + 2); c.stroke();
    c.restore();
    c.strokeStyle = INK; c.lineWidth = Math.max(1, w * 0.018); c.stroke();
    c.fillStyle = '#33547c';
    c.fillRect(w * 0.17, top, w * 0.045, bh * 0.9);
    c.fillRect(w * 0.78, top, w * 0.045, bh * 0.9);
    c.strokeStyle = '#e8c46a'; c.lineWidth = Math.max(0.7, w * 0.012);
    c.setLineDash([w * 0.035, w * 0.03]);
    c.beginPath();
    c.moveTo(w * 0.05, top + bh * 0.62);
    c.quadraticCurveTo(w / 2, top + bh * 0.72, w * 0.95, top + bh * 0.62);
    c.stroke();
    /* back pocket with a curved flap */
    c.beginPath();
    c.moveTo(w * 0.60, top + bh * 0.5); c.lineTo(w * 0.86, top + bh * 0.46);
    c.lineTo(w * 0.84, top + bh * 1.12); c.lineTo(w * 0.62, top + bh * 1.06);
    c.closePath(); c.stroke();
    c.beginPath();
    c.moveTo(w * 0.62, top + bh * 0.78); c.quadraticCurveTo(w * 0.73, top + bh * 0.9, w * 0.84, top + bh * 0.74);
    c.stroke();
    c.setLineDash([]);
    c.restore();
  }

  function drawHat(c, G) {
    var w = G.w, h = G.h, x = G.w / 2 + G.w * 0.16, y = G.cy - G.b * 0.98;
    c.save();
    c.translate(x, y); c.rotate(0.16);
    var hg = c.createLinearGradient(-w * 0.1, 0, w * 0.1, -h * 0.3);
    hg.addColorStop(0, '#8c1230'); hg.addColorStop(0.5, '#e8354f'); hg.addColorStop(1, '#ff8a6a');
    c.fillStyle = hg;
    c.beginPath();
    c.moveTo(-w * 0.10, 0); c.quadraticCurveTo(0, -h * 0.05, w * 0.10, 0);
    c.lineTo(w * 0.02, -h * 0.30); c.lineTo(-w * 0.03, -h * 0.29);
    c.closePath(); c.fill();
    c.fillStyle = '#ffd84a';
    c.beginPath(); c.arc(0, -h * 0.31, w * 0.035, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.45)'; c.lineWidth = Math.max(1, w * 0.010);
    c.beginPath(); c.moveTo(-w * 0.06, -h * 0.09); c.lineTo(w * 0.06, -h * 0.12); c.stroke();
    c.restore();
  }

  function drawShades(c, G) {
    var w = G.w, h = G.h, y = G.cy - G.b * 0.42, lw = w * 0.17, lh = h * 0.11;
    c.save();
    c.fillStyle = 'rgba(10,12,16,0.95)';
    c.beginPath();
    c.roundRect(G.w / 2 - lw - w * 0.02, y - lh / 2, lw, lh, [lh * 0.3, lh * 0.42, lh * 0.5, lh * 0.35]);
    c.roundRect(G.w / 2 + w * 0.02, y - lh / 2, lw, lh, [lh * 0.42, lh * 0.3, lh * 0.35, lh * 0.5]);
    c.fill();
    c.fillStyle = '#171a20';
    c.fillRect(G.w / 2 - w * 0.025, y - lh * 0.14, w * 0.05, lh * 0.26);
    /* glass reflection */
    var rg = c.createLinearGradient(0, y - lh / 2, w * 0.2, y + lh / 2);
    rg.addColorStop(0, 'rgba(255,255,255,0.34)'); rg.addColorStop(0.5, 'rgba(255,255,255,0.04)');
    rg.addColorStop(1, 'rgba(120,190,255,0.10)');
    c.fillStyle = rg;
    c.beginPath();
    c.roundRect(G.w / 2 - lw - w * 0.02, y - lh / 2, lw, lh, [lh * 0.3, lh * 0.42, lh * 0.5, lh * 0.35]);
    c.roundRect(G.w / 2 + w * 0.02, y - lh / 2, lw, lh, [lh * 0.42, lh * 0.3, lh * 0.35, lh * 0.5]);
    c.fill();
    c.restore();
  }

  global.SKIN = {
    render: render, shader: renderShader, SPEC: SPEC, SS: SS,
    /* the frames the renderer knows: 0 clenched, 1 spread, 2 straining */
    FRAMES: FRAMES,
    /* the sprite cache, so a harness can prove the shading was paid for while
       the player was still at the title, and not in the frame they needed it */
    skinKinds: function () { return Object.keys(SPEC); },
    cached: function () { return Object.keys(cache); },
    /* silhouette measurements, so "does it read as a buttock" is a number a
       test can fail: fill ratio, where the body is widest, whether the legs
       are actually separated at the bottom, how far the cleft runs up the
       centre line, and left/right balance */
    /* the face the renderer is going to draw for this kind - the style table
       is exposed so the harness can assert the two sexes are actually drawn
       with different instructions, rather than guessing from pixels at 112 px
       where stipple and line-work blur into the same ink count */
    faceStyle: function (kind) {
      var f = FACE[kind] || FACE.peach, S = SPEC[kind];
      return { sex: S.sex === 'm' ? 'm' : 'f', brow: f.brow, mouth: f.mouth,
               lash: f.lash || 0, stubble: f.stubble || 0 };
    },
    shape: function (kind, frame) {
      var s = render(kind, frame), S = SPEC[kind];
      var W = s.cv.width, H = s.cv.height, d = s.cv.getContext('2d').getImageData(0, 0, W, H).data;
      /* measure the BODY, not the wings: a winged sprite's canvas is bigger
         than the body centred inside it */
      var bs = S.body || 1;
      var x0 = Math.round(W * (1 - bs) / 2), x1 = Math.round(W * (1 + bs) / 2);
      var y0 = Math.round(H * (1 - bs) / 2), y1 = Math.round(H * (1 + bs) / 2);
      var bw = x1 - x0, bh = y1 - y0, mid = Math.round((x0 + x1) / 2);
      var solid = function (x, y) { return d[(y * W + x) * 4 + 3] >= 40; };
      var fill = 0, left = 0, right = 0, runs = [], half = [];
      for (var y = y0; y < y1; y++) {
        var n = 0, lo = -1, hi = -1;
        for (var x = x0; x < x1; x++) if (solid(x, y)) {
          n++; if (x < mid) left++; else right++;
          if (lo < 0) lo = x; hi = x;
        }
        runs.push(n); half.push(hi >= lo ? hi - lo + 1 : 0); fill += n;
      }
      var widestRow = 0;
      for (var k = 0; k < Math.floor(bh * 0.7); k++) if (runs[k] > runs[widestRow]) widestRow = k;
      var wide = Math.max(1, half[widestRow]);
      var waist = half[Math.round(bh * 0.06)] / wide;      /* the pinch under the ribs */
      var hem = half[Math.round(bh * 0.95)] / wide;        /* the thigh is much narrower */
      var gapAt = function (fy) {
        var yy = y0 + Math.floor(bh * fy), g = 0;
        for (var a = 1; a <= mid - x0; a++) if (solid(mid - a, yy)) break; else g++;
        for (var b = 1; b <= x1 - mid; b++) if (solid(mid + b, yy)) break; else g++;
        return g;
      };
      var gap = gapAt(0.92);
      /* the pelvis, and whether the legs come together going down: the wider
         female pelvis sets the thighs further apart under the fold and angles
         them in to a nearer knee, so the gap NARROWS as it falls */
      var widePx = half[widestRow] / SS;            /* the whole hip, world px */
      var hipRow = Math.round(bh * 0.36);
      var hipF = half[hipRow] / wide;
      var hipPx = half[Math.round(bh * 0.30)] / SS;   /* world px, so the sexes can be compared */
      var thighF = half[Math.round(bh * 0.86)] / wide;
      var converge = gapAt(0.80) - gapAt(0.965);
      var deep = 0;
      for (var y2 = y1 - 1; y2 >= y0; y2--) if (!solid(mid, y2)) deep++; else break;
      return { fill: +(fill / (bw * bh)).toFixed(3), widestAt: +(widestRow / bh).toFixed(2),
               legGap: Math.round(gap / SS), cleftRise: +(deep / bh).toFixed(2),
               waist: +waist.toFixed(2), hem: +hem.toFixed(2),
               hip: +hipF.toFixed(3), hipPx: +hipPx.toFixed(1), widePx: +widePx.toFixed(1),
               thigh: +thighF.toFixed(3),
               converge: Math.round(converge / SS),
               balance: +(left / Math.max(1, right)).toFixed(3) };
    },
    /* statistics for the harness: ink, distinct tones, specular pixels */
    stats: function (kind, frame) {
      var s = render(kind, frame);
      var d = s.cv.getContext('2d').getImageData(0, 0, s.cv.width, s.cv.height).data;
      var n = 0, lum = [], spec = 0, hist = {};
      for (var i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 40) continue;
        n++;
        var v = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        lum.push(v); hist[Math.round(v)] = 1;
        if (v > 246) spec++;
      }
      lum.sort(function (a, b) { return a - b; });
      return { ink: n, tones: Object.keys(hist).length, specPx: spec,
               p10: Math.round(lum[Math.floor(lum.length * 0.1)]),
               p50: Math.round(lum[Math.floor(lum.length * 0.5)]),
               p90: Math.round(lum[Math.floor(lum.length * 0.9)]),
               w: s.w, h: s.h };
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
