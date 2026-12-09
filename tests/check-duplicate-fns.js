/* Duplicate top-level function gate.

   public/index.html is one page with many <script> blocks, and every one of them shares the same global
   scope. Declare `function esc(...)` in two blocks and the second silently replaces the first: the file
   compiles, the page runs, and every edit to the first definition is a no-op. That is how the tracking
   head builder sat in a pageHtml nobody called for an hour - it was not a bug in the feature, it was a
   second declaration of the same function. No behaviour test can see this, because behaviour is correct;
   the code is just dead.

   So: parse the page, count every top-level `function name(` in every script block, and fail on any name
   that appears more than once. Column-0 declarations only, which is what a top-level function looks like
   in this file; nested and `var f = function` forms are not top-level and are ignored on purpose.

   Run: node tests/check-duplicate-fns.js [file]
   Exit 0 = no name declared twice; 1 = at least one is, and each one is listed with its line numbers. */
const fs = require('fs');
const FILE = process.argv[2] || 'public/index.html';
const src = fs.readFileSync(FILE, 'utf8');
const lines = src.split('\n');

const decls = new Map();
let scanned = 0;
lines.forEach((ln, i) => {
  const m = /^function\s+([A-Za-z0-9_$]+)\s*\(/.exec(ln);
  if (!m) return;
  scanned++;
  if (!decls.has(m[1])) decls.set(m[1], []);
  decls.get(m[1]).push(i + 1);
});

const dups = [...decls.entries()].filter(([, at]) => at.length > 1);

if (!scanned) {
  /* A parse that found nothing is not a pass. */
  console.log('NOT RUN: no top-level function declarations found in ' + FILE + ' - the parse is wrong, not the file');
  process.exit(78);
}

dups.forEach(([name, at]) => {
  console.log('FAIL function ' + name + ' is declared ' + at.length + ' times, at lines ' + at.join(', ') +
    ' - only the last one can ever run');
});

console.log((dups.length ? 'FAIL ' : 'PASS ') + scanned + ' top-level functions in ' + FILE + ', ' +
  decls.size + ' distinct names, ' + dups.length + ' declared more than once');

if (dups.length) {
  console.log('duplicate function gate failed');
  process.exit(1);
}
console.log('duplicate function gate passed');
