/* Name-collision gate for public/index.html.

   The page is one file with many <script> blocks sharing a global scope, and inside a block a second
   declaration of the same name silently replaces the first: the file compiles, the page runs, and every
   edit to the first definition is a no-op. That is how the tracking head builder sat in a pageHtml nobody
   called.

   Two earlier versions of this gate were wrong, in opposite directions, and both mistakes are recorded
   here because the parser is the hard part:
     1. counting every column-0 "function name(" flagged 20 names, 19 of them private helpers in separate
        (function(){ ... })() blocks that never shared a scope;
     2. following a wrapper only when it opened at the start of a line missed wrappers that open mid-line
        or indented, so it still flagged a private el() as a collision with the global one, and deleting
        the global one broke the page.

   So this scans each script block character by character, tracking strings, template literals, comments
   and brace depth, and records the depth at each declaration. Two declarations collide only when they sit
   at the same depth in the same block - that is the one case where the later one makes the earlier dead.

   Run: node tests/check-duplicate-fns.js [file]
   Exit 0 = no name declared twice at one depth in one block; 1 = at least one is, listed with lines;
   78 = the parse found nothing, which means the parse is wrong rather than the file being clean. */
const fs = require('fs');
const FILE = process.argv[2] || 'public/index.html';
const src = fs.readFileSync(FILE, 'utf8');

/* Split into script blocks, keeping the line number each block starts on. */
/* Only a <script> that begins its own line starts a block. The page also contains the text "<script>"
   inside strings (the mini-app builders emit whole documents as string literals), and treating those as
   blocks parses the same function body five times and invents collisions that do not exist. */
const blocks = [];
const tag = /^[ \t]*<script\b[^>]*>/gm;
let m;
while ((m = tag.exec(src))) {
  const start = m.index + m[0].length;
  const end = src.indexOf('</script>', start);
  if (end < 0) break;
  const lineAt = off => src.slice(0, off).split('\n').length;
  blocks.push({ code: src.slice(start, end), line0: lineAt(start) });
  tag.lastIndex = end;
}
/* A plain .js file has no blocks: treat it as one scope so the gate can be proved on a scratch file. */
if (!blocks.length) blocks.push({ code: src, line0: 1 });

/* Walk code, skipping strings, templates and comments, and record every declaration together with the
   scope it actually lives in. Depth alone is not a scope: two functions at the same nesting depth under
   different parents are different scopes, which is how five mini-app bodies each declaring their own
   draw() were reported as collisions with each other. The scope is the nearest enclosing function body,
   identified by the offset where its brace opens. */
function declarations(code, line0) {
  const out = [];
  let i = 0, line = line0;
  let prevSig = '';
  let pendingFn = false;
  const stack = [{ id: 'global', fn: false }];
  while (i < code.length) {
    const c = code[i];
    if (c === '\n') { line++; i++; continue; }
    if (c === '/' && code[i + 1] === '/') { while (i < code.length && code[i] !== '\n') i++; continue; }
    if (c === '/' && code[i + 1] === '*') { i += 2; while (i < code.length && !(code[i] === '*' && code[i + 1] === '/')) { if (code[i] === '\n') line++; i++; } i += 2; continue; }
    if (c === '"' || c === "'" || c === '`') {
      const q = c; i++;
      while (i < code.length && code[i] !== q) { if (code[i] === '\\') i++; else if (code[i] === '\n') line++; i++; }
      i++; prevSig = q; continue;
    }
    if (c === '{') {
      const top = stack[stack.length - 1];
      if (pendingFn) { stack.push({ id: 'fn' + i, fn: true }); pendingFn = false; }
      else stack.push({ id: top.id, fn: false });
      i++; prevSig = c; continue;
    }
    if (c === '}') { if (stack.length > 1) stack.pop(); i++; prevSig = c; continue; }
    if (/[A-Za-z_$]/.test(c) && !/[A-Za-z0-9_$]/.test(prevSig)) {
      const rest = code.slice(i, i + 400);
      const mm = /^function(?:\s+([A-Za-z0-9_$]+)\s*|\s*)\(/.exec(rest);
      if (mm) {
        if (mm[1]) out.push({ name: mm[1], scope: stack[stack.length - 1].id, line });
        pendingFn = true;
      }
      const word = /^[A-Za-z0-9_$]+/.exec(rest)[0];
      i += word.length; prevSig = word.slice(-1); continue;
    }
    if (!/\s/.test(c)) prevSig = c;
    i++;
  }
  return out;
}

const scopes = new Map(); // `${block}:${depth}` -> Map(name -> [lines])
let scanned = 0;
blocks.forEach((b, bi) => {
  declarations(b.code, b.line0).forEach(d => {
    scanned++;
    const key = bi + ':' + d.scope;
    if (!scopes.has(key)) scopes.set(key, new Map());
    const m2 = scopes.get(key);
    if (!m2.has(d.name)) m2.set(d.name, []);
    m2.get(d.name).push(d.line);
  });
});

if (!scanned) {
  console.log('NOT RUN: no function declarations found in ' + FILE + ' - the parse is wrong, not the file');
  process.exit(78);
}

const dups = [];
for (const [scope, names] of scopes) for (const [name, at] of names) if (at.length > 1) dups.push({ scope, name, at });

dups.forEach(d => console.log('FAIL ' + d.name + ' is declared ' + d.at.length + ' times in one scope (block:scope ' +
  d.scope + '), at lines ' + d.at.join(', ') + ' - the later one makes the earlier dead'));

const distinct = [...scopes.values()].reduce((a, x) => a + x.size, 0);
console.log((dups.length ? 'FAIL ' : 'PASS ') + scanned + ' function declarations in ' + FILE + ' across ' +
  blocks.length + ' script blocks, ' + distinct + ' distinct names in scope, ' + dups.length + ' colliding');

if (dups.length) { console.log('name collision gate failed'); process.exit(1); }
console.log('name collision gate passed');
