/* =====================================================================
   ASS INVADERS — ASSETS: where a picture or a recording came from
   GPL-3.0-only — SPDX: GPL-3.0-only, full text in LICENSE.txt
   Copyright (C) 2026 sussjb99 — absolutely no warranty; see LICENSE.txt
   ---------------------------------------------------------------------
   There are two builds of this game and they differ in exactly one thing:
   how the media reaches the page.

     ship  (assinvaders.html)  tools/bundle.py inlines every PNG and WAV as
             base64: `window.ASSET_DATA = { 'sprites/peach-f0.png': '…' }`.
             Nothing is fetched, so the single file works from file://, with
             no server and no network, forever.

     dev   (dev.html)          the assets are ordinary files next to the page:
             `window.ASSET_ROOT = 'assets/'`. You can open
             assets/sprites/peach-f0.png in an image editor, overwrite it, and
             reload to see it. That needs a server (`npm run serve`), because a
             file:// page is not allowed to read its own folder — which is also
             why the shipped file has never fetched anything.

   Either way a caller asks for one key and gets a promise, and a missing
   asset resolves null instead of throwing. That is deliberate: the procedural
   renderer stays in the build as the fallback, exactly as the audio engine
   plays the nine recordings when they decoded and synthesises when they did
   not. So an asset can be absent, hand-deleted, or half-written, and the game
   still draws the thing itself rather than showing a hole.
   ===================================================================== */
(function (global) {
  'use strict';

  var DATA = global.ASSET_DATA || null;     /* ship: key -> base64 */
  var ROOT = global.ASSET_ROOT || '';       /* dev:  'assets/'     */
  /* A tool that has to see the procedural drawing - bake-sprites writing the
     PNGs, --check diffing files against code - turns this on before the page
     boots. Without it the tools would be baking whatever the loader already
     decoded, i.e. a PNG against itself. */
  var OFF = !!global.ASSETS_OFF;

  var imageP = {}, imageDone = {};          /* requested / decoded */
  var byteP = {}, byteDone = {};
  var asked = [], missing = [], skipped = [];

  function inline(key) { return DATA ? DATA[key] : null; }

  function b64ToBytes(b64) {
    var s = atob(b64), u = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return u.buffer;
  }

  /* ----------------------------------------------------------- images */

  function image(key) {
    if (imageP[key]) return imageP[key];
    asked.push(key);
    imageP[key] = new Promise(function (res) {
      if (OFF) { skipped.push(key); res(null); return; }
      var b = inline(key);
      /* in the shipped page the only media there is, is the media that was
         inlined: a key that is not in ASSET_DATA was left to the renderer on
         purpose, so it is skipped, never counted as a failed load */
      if (DATA && !b) { skipped.push(key); res(null); return; }
      if (!b && !ROOT) { missing.push(key); res(null); return; }
      var im = new Image();
      im.onload = function () { imageDone[key] = im; res(im); };
      im.onerror = function () { missing.push(key); res(null); };
      im.src = b ? 'data:image/png;base64,' + b : ROOT + key;
    });
    return imageP[key];
  }

  /* The synchronous hot path: is it decoded, without starting a load? */
  function peek(key) { return OFF ? null : (imageDone[key] || null); }

  /* ------------------------------------------------------- byte blobs */

  function bytes(key) {
    if (byteP[key]) return byteP[key];
    asked.push(key);
    byteP[key] = Promise.resolve().then(function () {
      if (OFF) { skipped.push(key); return null; }
      var b = inline(key);
      if (b) { byteDone[key] = b64ToBytes(b); return byteDone[key]; }
      if (!b && !ROOT) { missing.push(key); return null; }
      if (DATA && !b) { skipped.push(key); return null; }
      return fetch(ROOT + key).then(function (r) {
        if (!r.ok) throw new Error(key + ' -> ' + r.status);
        return r.arrayBuffer();
      }).then(function (ab) { byteDone[key] = ab; return ab; })
        .catch(function () { missing.push(key); return null; });
    });
    return byteP[key];
  }

  function peekBytes(key) { return byteDone[key] || null; }

  /* ------------------------------------------------------------- boot */

  /* Everything asked for so far. The game boots on this, so by the first frame
     the sprites and the samples are decoded and nothing has to wait mid-play. */
  function ready() {
    return Promise.all(Object.keys(imageP).map(function (k) { return imageP[k]; })
      .concat(Object.keys(byteP).map(function (k) { return byteP[k]; })));
  }

  global.ASSETS = {
    image: image, peek: peek, bytes: bytes, peekBytes: peekBytes, ready: ready,
    off: function (v) { OFF = v !== false; return OFF; },
    isOff: function () { return OFF; },
    mode: function () { return OFF ? 'off' : (DATA ? 'inline' : (ROOT ? 'fetch' : 'none')); },
    asked: function () { return asked.slice(); },
    missing: function () { return missing.slice(); },
    skipped: function () { return skipped.slice(); },
    decoded: function () { return Object.keys(imageDone).length + Object.keys(byteDone).length; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
