#!/usr/bin/env node
/* Keep MANIFEST.md true to the repository.

   A hand-written inventory rots: the day someone adds a file, the document
   quietly starts lying, and a lying inventory is worse than none. So the manifest
   is checked against `git ls-files`:

     - every tracked file must appear exactly once, as the first cell of a table
       row, in backticks;
     - nothing listed there may be untracked or missing on disk;
     - no description may still say TODO.

     node tools/manifest-check.mjs            the check, as CI runs it
     node tools/manifest-check.mjs --write    append what is missing, with a TODO
                                              description for you to replace

   Directories are not listed - a manifest that names a directory makes two
   promises at once, and only one of them can be checked. Rows whose first cell
   is not a backticked path (the generated-directories table at the end of
   MANIFEST.md) are ignored on purpose.
*/
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOC = path.join(ROOT, 'MANIFEST.md');

const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' })
  .split('\n').map((s) => s.trim()).filter(Boolean);

if (!existsSync(DOC)) {
  console.log('FAIL  MANIFEST.md is missing. Create it with one table row per tracked file.');
  process.exit(1);
}
const doc = readFileSync(DOC, 'utf8');

/* the first cell of each table row, if it is a backticked path */
const listed = [];
for (const line of doc.split('\n')) {
  const m = /^\|\s*`([^`]+)`\s*\|/.exec(line);
  if (m) listed.push(m[1].trim());
}

const trackedSet = new Set(tracked);
const dupes = listed.filter((p, i) => listed.indexOf(p) !== i);
const missing = tracked.filter((p) => !listed.includes(p));
const stale = listed.filter((p) => !trackedSet.has(p));
const todos = [...doc.matchAll(/^\|\s*`([^`]+)`\s*\|([^\n]*)/gm)]
  .filter((m) => /\bTODO\b/.test(m[2])).map((m) => m[1]);

if (process.argv.includes('--write')) {
  const extra = missing.map((p) => `| \`${p}\` | TODO what it is |`).join('\n');
  if (extra) {
    writeFileSync(DOC, doc.replace(/\s*$/, '\n\n') + '## Needs a description\n\n| File | What it is |\n|---|---|\n'
      + extra + '\n', { flag: 'a' });
    console.log(`appended ${missing.length} entr${missing.length === 1 ? 'y' : 'ies'} with TODO descriptions - replace them and re-run`);
  } else console.log('nothing missing');
  process.exit(0);
}

const problems = [];
if (missing.length) problems.push(`undocumented tracked file(s):\n  ${missing.join('\n  ')}`);
if (stale.length) problems.push(`listed but not tracked:\n  ${stale.join('\n  ')}`);
if (dupes.length) problems.push(`listed more than once:\n  ${[...new Set(dupes)].join('\n  ')}`);
if (todos.length) problems.push(`description still a TODO:\n  ${todos.join('\n  ')}`);

if (problems.length) {
  console.log('FAIL  MANIFEST.md does not match the repository.');
  for (const p of problems) console.log('\n' + p);
  console.log('\nfix the table, or add the gaps with: node tools/manifest-check.mjs --write');
  process.exit(1);
}
console.log(`clean  MANIFEST.md names all ${tracked.length} tracked file(s), once each, none stale`);
