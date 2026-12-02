/* tools/lint-scan.mjs — a scanner for the bug classes that have actually bitten
   this fork, not a general linter:

     1. the same name declared twice in the SAME scope — the later one wins
        silently. Two `function plunger()` in art.js once ate a day: the game
        kept calling the old sprite and no art edit did anything.
     2. a call into another module that module does not export (S2.honk(): the
        horn lives on SFX, not the synth, and it threw inside waveCleared).
     3. records whose creation sites disagree about which fields exist — the
        NaN family (o.hp, u.total, u.canopyTop, S.sss).
     4. exports nothing consumes.

   Scope is real: the file is walked character by character with strings and
   comments skipped and a stack of enclosing braces labelled by the function
   each brace belongs to. Indentation is NOT scope — treating it as such
   produced 50 false positives the first time this was written.

   Run: node tools/lint-scan.mjs        (exit 1 if anything is broken)
*/
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const MODS = ['art.js', 'skin.js', 'sfx.js', 'sfx2.js', 'game.js'];
const ALIAS = { A: 'art.js', SK: 'skin.js', S1: 'sfx.js', S2: 'sfx2.js' };

const src = {};
for (const m of MODS) src[m] = readFileSync(path.join(root, 'src', m), 'utf8');

/* every harness and tool, so "never used" means never used ANYWHERE */
let consumers = '';
for (const dir of ['test', 'tools']) {
  for (const f of readdirSync(path.join(root, dir))) {
    if (/\.(mjs|js|sh)$/.test(f)) consumers += readFileSync(path.join(root, dir, f), 'utf8') + '\n';
  }
}

const problems = [];
const notes = [];

/* ------------------------------------------------- strip strings and comments */
function strip(text) {
  const out = text.split('');
  let i = 0; const n = text.length;
  while (i < n) {
    const c = text[i], d = text[i + 1];
    if (c === '/' && d === '/') { while (i < n && text[i] !== '\n') { out[i] = ' '; i++; } continue; }
    if (c === '/' && d === '*') {
      while (i < n && !(text[i] === '*' && text[i + 1] === '/')) { if (text[i] !== '\n') out[i] = ' '; i++; }
      out[i] = ' '; out[i + 1] = ' '; i += 2; continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      const q = c; i++;
      while (i < n && text[i] !== q) { if (text[i] === '\\') { out[i] = ' '; i++; } if (text[i] !== '\n') out[i] = ' '; i++; }
      out[i] = ' '; i++; continue;
    }
    i++;
  }
  return out.join('');
}

const stripped = {};
for (const m of MODS) stripped[m] = strip(src[m]);
const lineOf = (t, i) => t.slice(0, i).split('\n').length;

/* ------------------------------------------ 1. same-name declarations in one scope */
for (const m of MODS) {
  const t = stripped[m];
  const stack = [];
  const decls = new Map();
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '{') {
      const back = t.slice(Math.max(0, i - 90), i);
      const fn = /function\s+([A-Za-z_$][\w$]*)\s*\([^()]*$/.exec(back);
      const anon = /([A-Za-z_$][\w$]*)\s*=\s*function\s*\([^()]*$/.exec(back);
      const kw = /\b(if|for|while|switch|try|catch|else|do|return)\b[^{}()]*$/.exec(back);
      stack.push(fn ? 'fn:' + fn[1] : anon ? 'fn:' + anon[1] : kw ? 'blk:' + kw[1] : 'blk@' + lineOf(t, i));
      continue;
    }
    if (c === '}') { if (stack.length) stack.pop(); continue; }
    if (c !== 'v' && c !== 'f' && c !== 'l' && c !== 'c') continue;
    if (i > 0 && /[.\w$]/.test(t[i - 1])) continue;
    const dm = /^(function|var|let|const)\s+([A-Za-z_$][\w$]*)/.exec(t.slice(i, i + 40));
    if (!dm) continue;
    const at = i;
    i += dm[0].length - 1;
    const scope = stack.join('/');
    const key = scope + ' :: ' + dm[2];
    if (!decls.has(key)) decls.set(key, []);
    decls.get(key).push({ line: lineOf(t, at), kw: dm[1] });
  }
  for (const [key, hits] of decls) {
    if (hits.length < 2) continue;
    problems.push(`dup  ${m}:${hits.map((h) => h.line).join(':')}: ${hits[0].kw} ${key.split(' :: ')[1]} declared ${hits.length} times in the same scope (${key.split(' :: ')[0]}) — the LAST one wins silently`);
  }
  const byName = new Map();
  for (const [key, hits] of decls) {
    const [scope, name] = key.split(' :: ');
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push({ scope, lines: hits.map((h) => h.line) });
  }
  for (const [name, where] of byName) {
    if (where.length < 2) continue;
    for (let a = 0; a < where.length; a++) {
      for (let b = a + 1; b < where.length; b++) {
        const A = where[a].scope, B = where[b].scope;
        if (A !== B && (B.startsWith(A + '/') || A.startsWith(B + '/'))) {
          notes.push(`shadow ${m}: ${name} at ${where[a].lines.join(',')} declared again inside it at ${where[b].lines.join(',')}`);
        }
      }
    }
  }
}

/* ------------------------------------------------- 2. cross-module call sites */
function exportKeys(m) {
  const t = stripped[m];
  const keys = new Set();
  const objs = [
    ...t.matchAll(/global\.[A-Z0-9_]+\s*=\s*\{([\s\S]*?)\n {2}\};/g),
    ...t.matchAll(/\bvar out = \{([\s\S]*?)\n {2}\};/g),
  ];
  for (const o of objs) for (const mm of o[1].matchAll(/(?:^|[,{])\s*([A-Za-z_$][\w$]*)\s*:/gm)) keys.add(mm[1]);
  for (const mm of t.matchAll(/^\s*out\.([A-Za-z_$][\w$]*)\s*=/gm)) keys.add(mm[1]);
  return keys;
}
const api = {};
for (const m of MODS) api[m] = exportKeys(m);
notes.push(`api  export counts: ${MODS.map((m) => `${m}=${api[m].size}`).join('  ')}`);

const usedBy = {};
for (const m of MODS) usedBy[m] = new Set();
for (const m of MODS) {
  const t = stripped[m];
  for (const [alias, mod] of Object.entries(ALIAS)) {
    for (const mm of t.matchAll(new RegExp(`\\b${alias}\\.([A-Za-z_$][\\w$]*)`, 'g'))) {
      usedBy[mod].add(mm[1]);
      if (!api[mod].has(mm[1])) {
        problems.push(`api  ${m}:${lineOf(t, mm.index)} calls ${alias}.${mm[1]}, which ${mod} does not export`);
      }
    }
  }
}
const gameApi = new Set([...stripped['game.js'].matchAll(/^\s{4}([A-Za-z_$][\w$]*)\s*:/gm)].map((m) => m[1]));
/* NOT stripped: the harness calls these from inside page-eval strings, and the
   string-stripping used for scope analysis would hide every one of them */
const consumerSrc = consumers;
for (const m of MODS) {
  /* an export used only bare, inside its own module, is still used */
  const dead = [...api[m]].filter((k) => !usedBy[m].has(k) &&
    !new RegExp(`\\b${k}\\s*\\(`).test(stripped[m].replace(new RegExp(`(function|var|let|const)\\s+${k}\\b`), '')) &&
    !new RegExp(`\\b(?:ASS|SK|A|SKIN|ART|SFX|SFX1|S2|S1)\\.${k}\\b`).test(consumerSrc));
  if (dead.length) notes.push(`dead ${m}: exported, called nowhere in src/test/tools: ${dead.join(', ')}`);
}
const deadGame = [...gameApi].filter((k) => !new RegExp(`ASS\\.${k}\\b`).test(consumerSrc));
if (deadGame.length) notes.push(`dead game.js: ASS hooks no harness or tool calls: ${deadGame.join(', ')}`);

/* ------------------------------------------- 3. record creation sites disagree */
for (const rec of ['inv', 'bombs', 'shots', 'parts', 'words', 'splats']) {
  const t = src['game.js'];
  const sites = [...t.matchAll(new RegExp(`G\\.${rec}\\.push\\(\\{([\\s\\S]{0,500}?)\\}\\);`, 'g'))];
  if (!sites.length) { problems.push(`rec  G.${rec}: no creation site matched`); continue; }
  const shapes = sites.map((s) => {
    const keys = new Set();
    for (const mm of s[1].matchAll(/(?:^|[,{])\s*([A-Za-z_$][\w$]*)\s*:/gm)) keys.add(mm[1]);
    return { keys, line: lineOf(t, s.index) };
  });
  const union = new Set(shapes.flatMap((s) => [...s.keys]));
  const missing = [...union].filter((k) => shapes.some((s) => !s.keys.has(k)));
  if (missing.length) {
    problems.push(`rec  G.${rec}: ${shapes.length} creation sites disagree — ${missing.join(', ')} absent from at least one (${shapes.map((s) => 'L' + s.line + ':' + s.keys.size + ' fields').join('  ')})`);
  }
}

/* --------------------------------------------------------------- report */
for (const n of notes) console.log('note  ' + n);
console.log('');
for (const p of problems) console.log('BAD   ' + p);
if (!problems.length) console.log('clean  no same-scope duplicates, no dangling cross-module calls, record shapes agree');
process.exit(problems.length ? 1 : 0);
