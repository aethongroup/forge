#!/usr/bin/env node
/* Nothing we ship may ask a question with the browser's own dialog.
 *
 * confirm(), alert() and prompt() are answered by the host. A WebView shows them only if the shell
 * implements the callback, and the Android shell these apps are opened in does not: the press produced
 * no dialog, no delete and no error, which reads to the person as a broken app. The same page inside
 * Electron answered fine, so nothing on our side ever noticed.
 *
 * The replacement is in the page: arm() turns the control itself into the question and names what it is
 * about to remove, and say()/askBox() draw a question or a message in the DOM, where it renders wherever
 * the page renders. This test holds the line at zero - not a list of allowed exceptions, because an
 * exception list is how the next confirm() gets in.
 *
 * A scan that finds nothing is only evidence if it can find something: the same scanner runs on two
 * fixtures first, one where the call is code and one where it is a comment, and the test fails if it
 * cannot tell them apart.
 *
 * Exit 0 pass, 1 fail, 78 cannot run.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'public');
function notRun(why) { console.log('NOT RUN: ' + why); process.exit(78); }
function fail(why) { console.log('FAIL: ' + why); process.exitCode = 1; }
if (!fs.existsSync(path.join(PUB, 'index.html'))) notRun('no public/index.html');

/* Walk the text once, tracking comments and string literals. A hit is reported with the line it is on.
   Comments are dropped; strings are kept, because a template that emits alert() into a generated app is
   the same defect one step later. */
function scan(text) {
  const hits = [];
  let i = 0, line = 1, state = 'code', quote = '';
  while (i < text.length) {
    const c = text[i], n = text[i + 1];
    if (c === '\n') line++;
    if (state === 'code') {
      if (c === '/' && n === '/') { state = 'line'; i += 2; continue; }
      if (c === '/' && n === '*') { state = 'block'; i += 2; continue; }
      if (c === '"' || c === "'" || c === '`') { state = 'str'; quote = c; i++; continue; }
      if ((c === 'c' || c === 'a' || c === 'p') && !/[A-Za-z0-9_$.]/.test(text[i - 1] || ' ')) {
        const m = /^(confirm|alert|prompt)\s*\(/.exec(text.slice(i, i + 12));
        if (m) hits.push({ line: line, name: m[1] });
      }
      i++; continue;
    }
    if (state === 'line') { if (c === '\n') state = 'code'; i++; continue; }
    if (state === 'block') { if (c === '*' && n === '/') { state = 'code'; i += 2; continue; } i++; continue; }
    if (state === 'str') {
      /* A call written into a string is a call the page emits into a generated app: same defect, one
         step later, so it counts. Only comments are ignored. */
      if ((c === 'c' || c === 'a' || c === 'p') && !/[A-Za-z0-9_$.]/.test(text[i - 1] || ' ')) {
        const m = /^(confirm|alert|prompt)\s*\(/.exec(text.slice(i, i + 12));
        if (m) hits.push({ line: line, name: m[1], inString: true });
      }
      if (c === '\\') { i += 2; continue; }
      if (c === quote) state = 'code';
      i++; continue;
    }
  }
  return hits;
}

/* The scanner has to be able to answer yes before its no means anything. */
const CONTROL_CODE = 'var a=1;\nconfirm("delete?");\nalert("x");\nprompt("y");\n';
const CONTROL_COMMENT = '// confirm("delete?")\n/* alert("x") */\nvar s="confirm(1)";\n';
const codeHits = scan(CONTROL_CODE);
const commentHits = scan(CONTROL_COMMENT);
if (codeHits.length !== 3) { fail('the scanner found ' + codeHits.length + ' of 3 calls in a fixture where all three are code, so it cannot be trusted with a zero'); }
else console.log('ok   the scanner finds 3 of 3 calls in code');
if (commentHits.length !== 1) { fail('the scanner reported ' + commentHits.length + ' hits in a fixture whose calls are a line comment, a block comment and a string, so it does not tell code from comments'); }
else console.log('ok   the scanner ignores a call in a comment and still sees one inside a string');

/* Every shipped file that can carry script. */
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (['i18n', 'films', 'fonts', 'icons'].includes(e.name)) continue;
      walk(p, out);
    } else if (/\.(html|js|mjs)$/.test(e.name)) out.push(p);
  }
  return out;
}
const files = walk(PUB, []);
if (!files.length) notRun('no html/js under public/, so nothing was scanned');
const bytes = files.reduce((n, f) => n + fs.statSync(f).size, 0);
if (bytes < 100000) notRun('only ' + bytes + ' bytes under public/, which is too little to be the shipped page - the scan would pass on a tree it never read');
console.log('ok   scanned ' + files.length + ' shipped files, ' + bytes + ' bytes');

let bad = 0;
for (const f of files) {
  for (const h of scan(fs.readFileSync(f, 'utf8'))) {
    bad++;
    fail(path.relative(ROOT, f) + ':' + h.line + ' calls ' + h.name + '(), which a WebView host may never answer');
  }
}
if (!bad) console.log('ok   no confirm(), alert() or prompt() in any shipped file');

/* The replacement has to exist and be reachable from the generated apps, not only from the page. */
const page = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
const prelude = /var PRELUDE=\[([^\]]*)\]/.exec(page);
if (!prelude) fail('no PRELUDE array in public/index.html, so the generated apps were not checked at all');
else {
  const names = prelude[1].split(',').map((s) => s.trim());
  const need = ['arm', 'disarm', 'say'];
  const missing = need.filter((n) => !names.includes(n));
  if (missing.length) fail('the generated apps do not carry ' + missing.join(', ') + ' in their prelude, so their deletes fall back to nothing');
  else console.log('ok   the generated apps carry arm, disarm and say (prelude: ' + names.join(' ') + ')');
}
const arms = (page.match(/\barm\(/g) || []).length;
if (arms < 15) fail('only ' + arms + ' call sites use arm(), which is fewer than the deletes this page has - one of them went back to a dialog');
else console.log('ok   ' + arms + ' call sites ask through arm()');

console.log('\n' + (process.exitCode ? 'FAILED' : 'PASSED') + ': no browser dialogs in anything we ship.');
