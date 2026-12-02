/* package-web.mjs — assemble the folder you can copy onto another machine.
   usage: node tools/package-web.mjs

   dist-web/ass-invaders-web/
     index.html   the whole game: code, art, and nine CC0 recordings inlined
                  as base64. No server, no asset folder, no dependencies.
     HOWTO.txt    how to run it, what to play-test, what to report back.
     LICENSE.txt  GPL-3, verbatim. A GPL distribution has to carry its licence,
                  so it is copied next to the game rather than left at the root.

   The file is renamed to index.html so it works both ways: double-clicked
   from Explorer (file://) or dropped on any static web root.
*/
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, writeFileSync, statSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const outDir = path.join(root, 'dist-web', 'ass-invaders-web');

execFileSync('python3', [path.join(root, 'tools', 'bundle.py')], { stdio: 'inherit' });

mkdirSync(outDir, { recursive: true });
const src = path.join(root, 'assinvaders.html');
const dst = path.join(outDir, 'index.html');
copyFileSync(src, dst);
copyFileSync(path.join(root, 'LICENSE.txt'), path.join(outDir, 'LICENSE.txt'));

const buf = readFileSync(dst);
const sha = createHash('sha256').update(buf).digest('hex').slice(0, 16);
const kb = (statSync(dst).size / 1024).toFixed(1);

const howto = `ASS INVADERS - the 1280x720 build, for play-testing
===============================================================
file:    index.html   (${kb} KB, sha256 ${sha}...)
built:   ${new Date().toISOString()}
game:    assinvaders.html at the repo root is the same bytes
licence: GPL-3.0-only - the full text is in LICENSE.txt, next to this file

RUN IT
  Windows: double-click index.html. Chrome or Edge, any recent version.
           (Firefox works too. No internet needed - the sound effects are
           inside the file.)
  Anything: drop the folder on any static web root and open index.html.

CONTROLS
  left / right .... arrow keys, A/D, and the on-screen pad at the bottom
  fire ............ space, up arrow, W, or the FIRE button
  pause ........... P        quit to title .... Q        mute ... M
  Enter or SPACE on the title screen starts the run.

WHAT TO PLAY-TEST (this is the part I cannot judge from here)

  1. SOUND MIX - the big one. The whole game now runs on one compressor bus
     with a cap of 11 simultaneous voices.
       - does the marching heartbeat mask individual kills once the ranks
         thin out?
       - is it too loud / too quiet when a wave-clear fanfare lands on top
         of it?
       - does a rip from the far side of the field sound like it comes from
         the far side? (headphones make this obvious)
  2. DIFFICULTY. Fewer, bigger arses moved the balance a lot: the autopilot
     now clears NINE waves in 150 s and dies 16 times, all of them to poop -
     the ranks reached the line zero times. Is it too easy now? How many
     lives do *you* lose in wave 1?
  3. DO THEY READ AS ARSES? They are Monty Python paper cutouts now: three
     flat colours with hard edges, a bold ink outline all the way round, pen
     hatching in the shadow, and the same fitted contour underneath
     (tools/arse-fit.mjs measures it: waist 0.70 of the widest row, hem 0.59,
     knees coming back together). The back ranks' denim is flat blue with an
     ink edge instead of painted denim.
       - do they read as creatures now that they have faces?
       - can you see the eyes at all at this size, or only the brows?
       - is there too much face (nose? mouth?) or not enough?
       - each rank has its own expression: angry, dopey, gritted, gaping -
         can you tell them apart across the field?
       - when the wall blinks on the beat, do you SEE the beat?
       - is the ink outline too thick, too thin, too black?
       - do the legs read as legs, or as weird flaps?
  3b. THE FACE. They are novelty butt-head masks now: eyes on the cheeks, nose
      riding the crease, mouth across the bottom of it, pupils looking down at
      you. Is that the right amount of face for a game, or too much?
  3c. BIG BERHA. The flyby every 14 shots is 240 px wide and has PAPER WINGS.
      Does it read as a flying arse? Too big, too small, too daft?
  3d. THE GAP AND THE MARCH. The ranks stop 121 px (five drops) above your
      toilet and now sweep 13 sideways steps across the screen instead of 5.
      Right amount of room, or should the wall be closer?
  3d. THE MAN ON THE TOILET. There is a fellow sitting on the bowl and he is
      the one throwing the plungers; his arm loads behind him and comes over
      the top when you fire. He is part of the target now - a poop on his head
      kills you, which is why the ranks stop higher up. Does the throw read?
      Does the gap between the ranks and his head feel right?
  3d2. PLUMP, SEXES, GRIMACES. The bodies are fatter now (they fill 82% of
      their box and the thigh is 60%+ of the widest row), the ranks are half
      female and half male - wider lower pelvis, lashes and lips versus heavier
      brows and a stippled shadow - and the one that drops a poop pulls a face
      for half a second. Do the sexes read from across the field? Is "plump"
      enough, or still too flat? Is the grimace visible while you are dodging?
  3e. THE PLUNGER. The projectile is no longer a trailing paper stream (that
      wobbled and pointed the wrong way); it is a plunger, rubber bell leading.
      Is its direction obvious now?
  3f. DEATHS. The thing that kills you now stays on screen: the poop is stamped
      into the bowl with an ink burst, or the rank that reached the line is
      ringed with a line drawn down to your head. After you die, can you tell
      what got you?
  3g. ARMOUR, SPARKS AND COMBOS. From wave 2 the jeans in the back rank take two
       plungers (the first one says DENIM ARMOR!, flashes a paler cutout and
       throws sparks). Kill three in a row inside a couple of seconds and the
       score starts paying 5 more per chain. Does the armour feel fair, and do
       the sparks and the flash read as a hit rather than as decoration?
  3h. ANOTHER LIFE. Clearing a whole wave now hands you an extra toilet, up to
       five; past that the clear pays 150 points instead. Does three-to-five
       over a run feel right, or is it too forgiving?
  4. COVER. Shoot an umbrella for a while: the holes should grow cell by
     cell, and when it is spent it should flip inside out and stop
     protecting. Does that read on screen?
  5. FALL SPEED. The descent went from three drops to five. Does a wave feel
     too slow now, or about right?
  6. SIZE. Try a small window, full screen, and a phone-sized window. The
     board should stay 16:9 and everything should stay reachable.

IF SOMETHING IS BROKEN, SEND ME THESE URLS
  They run the built-in self-checks and print the verdict in the browser tab
  title (add them to the end of the file path):

    index.html#selftest    one scripted game: march, kill, cover, death
    index.html#stress      9000 frames of autopilot, watching for crashes
    index.html#render      draws one full frame and counts lit pixels
    index.html#layout      checks the 16:9 fit for this window size
    index.html#probe       audio + input hardware probe

  Tab title should read "ASS INVADERS [SELFTEST OK ...]" and so on. If it
  says FAIL, or the tab title never changes, that is a bug worth reporting
  with whatever the console (F12) shows.

KNOWN, NOT BROKEN
  - the first click/keypress is what unlocks audio; before that it is silent
    (that is a browser rule, not a bug). The bar at the bottom shows how
    many recordings loaded.
  - the arses are a fixed pixel size; only the props scale. The screen is
    designed for 1280x720 and scales proportionally.
`;
writeFileSync(path.join(outDir, 'HOWTO.txt'), howto);
console.log('\npackaged: ' + outDir);
console.log('  index.html  ' + kb + ' KB  sha256 ' + sha);
console.log('  HOWTO.txt');
console.log('  LICENSE.txt GPL-3.0-only');
