/* Duplicate top-level function gate, scope-aware.

   public/index.html is one page with many <script> blocks, and they are not all the same kind of scope.
   The main blocks declare their functions globally, where a second declaration of the same name silently
   replaces the first: the file compiles, the page runs, and every edit to the first definition is a no-op.
   That is how the tracking head builder sat in a pageHtml nobody called for an hour.

   Most of the later blocks, though, are wrapped as (function(){ ... })(); - their functions are private to
   the block. Two blocks each declaring their own esc() is not a defect and must not be reported as one:
   a gate that cries wolf on private helpers gets ignored, which is worse than no gate.

   So this parses the script blocks, tracks the wrapper depth, and reports a name only when it is declared
   more than once in the SAME scope - twice in the global scope, or twice inside one wrapped block.

   Run: node tests/check-duplicate-fns.js [file]
   Exit 0 = no name declared twice in one scope; 1 = at least one is, listed with its line numbers;
   78 = the parse found nothing, which means the parse is wrong rather than the file being clean. */
const fs = require('fs');
const FILE = process.argv[2] || 'public/index.html';
const lines = fs.readFileSync(FILE, 'utf8').split('\n');

let block = -1;
let depth = 0;
const scopes = new Map(); // scopeKey -> Map(name -> [lines])
let scanned = 0;

const add = (scope, name, ln) => {
  if (!scopes.has(scope)) scopes.set(scope, new Map());
  const m = scopes.get(scope);
  if (!m.has(name)) m.set(name, []);
  m.get(name).push(ln);
};

lines.forEach((ln, i) => {
  const n = i + 1;
  if (/^\s*<script\b/.test(ln)) {
    block++; depth = 0;
    /* a block can open its wrapper on the same line as the tag: <script id="logtop">(function(){ ... */
    const rest = ln.replace(/^\s*<script\b[^>]*>/, '');
    if (/\(function\s*\(\s*\)\s*\{/.test(rest)) depth++;
    return;
  }
  if (/^\s*<\/script>/.test(ln)) { depth = 0; return; }

  if (/^\(function\s*\(\s*\)\s*\{/.test(ln)) { depth++; return; }
  if (/^\}\)\(\);\s*$/.test(ln) || /^\}\)\(\);<\/script>/.test(ln)) { if (depth > 0) depth--; return; }

  const m = /^function\s+([A-Za-z0-9_$]+)\s*\(/.exec(ln);
  if (!m) return;
  scanned++;
  add(depth === 0 ? 'global' : 'block' + block, m[1], n);
});

const dups = [];
for (const [scope, names] of scopes) {
  for (const [name, at] of names) if (at.length > 1) dups.push({ scope, name, at });
}

if (!scanned) {
  console.log('NOT RUN: no function declarations found in ' + FILE + ' - the parse is wrong, not the file');
  process.exit(78);
}

dups.forEach(d => console.log('FAIL ' + d.name + ' is declared ' + d.at.length + ' times in the same scope (' +
  d.scope + '), at lines ' + d.at.join(', ') + ' - only the last one can ever run'));

const distinct = [...scopes.values()].reduce((a, m) => a + m.size, 0);
console.log((dups.length ? 'FAIL ' : 'PASS ') + scanned + ' function declarations in ' + FILE + ' across ' +
  (block + 1) + ' script blocks, ' + distinct + ' distinct names in scope, ' + dups.length +
  ' declared more than once in one scope');

if (dups.length) { console.log('duplicate function gate failed'); process.exit(1); }
console.log('duplicate function gate passed');
