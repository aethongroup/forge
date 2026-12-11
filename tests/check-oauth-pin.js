/* Every load of the shared DATUM handler carries the handler's current pin.
   Why this exists: the fleet guard in aethon-desktop reads `src="..."` attributes, and FORGE does not use one.
   public/index.html builds the URL in a variable and assigns it later -
     var SRC="https://datumhq.pages.dev/datum-oauth.v1.js"
   - so the shared check was green on a bare load for as long as it shipped. A bare URL is a cacheable request
   for whatever copy the browser has, and the older copy is the one whose check() deletes live sessions, so a
   returning person could be signed out by their own cache and it would look like a FORGE bug.
   So this scans the bytes of public/ for the URL in any form - attribute, variable, template literal, concat -
   and requires `?v=<pin>` on every one of them.

   The pin is not a literal in this file. It is read from the handler the world is served: fetch it, sha256 it,
   take the first 8 hex. That is the same derivation the shared pin file holds (datum-oauth.pin.json: sha256
   b627e0440800..., v b627e044), so this check cannot go stale the way a hand-written hash would, and it fails
   the moment the handler changes without the tree following it.

   Exit codes: 0 = every load is pinned to the served handler, 1 = a load is bare or pinned to something else,
   78 = the handler could not be read, so nothing here was measured and the ship is blocked rather than green. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const HANDLER = 'https://datumhq.pages.dev/datum-oauth.v1.js';
const HOST = 'datumhq.pages.dev/datum-oauth.v1.js';
const SCAN_EXT = new Set(['.html', '.htm', '.js', '.mjs', '.json', '.webmanifest', '.txt', '.svg']);
const SKIP_DIR = new Set(['node_modules', '.git', 'dist', 'build']);

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!SKIP_DIR.has(e.name)) walk(path.join(dir, e.name), out); continue; }
    if (SCAN_EXT.has(path.extname(e.name).toLowerCase())) out.push(path.join(dir, e.name));
  }
  return out;
}

/* Every occurrence of the handler URL that sits inside a quoted literal, with the query it carries.
   The opening quote is part of the match because it is what tells a load from prose: index.html mentions the
   URL in a comment ("... datum-oauth.v1.js holds the one copy of the exchange"), and a comment is not a load.
   A load always begins right after a quote in every form this app uses - src="https://...", var S="https://...",
   `https://...`, 'https://...' -
   so requiring the quote removes the prose case without parsing comments, which is the kind of parsing that
   goes wrong on a URL that itself contains //. */
const LOAD_RE = /["'`]https?:\/\/datumhq\.pages\.dev\/datum-oauth\.v1\.js[^"'`\s<>)]*/g;
function loads(text) {
  return (text.match(LOAD_RE) || []).map((m) => m.slice(1));
}

function scan(root, v) {
  const findings = [];
  let seen = 0;
  for (const file of walk(root)) {
    const rel = path.relative(root, file);
    const text = fs.readFileSync(file, 'utf8');
    for (const url of loads(text)) {
      seen++;
      if (!url.endsWith('?v=' + v)) findings.push(`${rel}: loads ${url} - every load must carry ?v=${v}`);
    }
  }
  return { findings, seen };
}

async function servedPin() {
  const r = await fetch(HANDLER, { headers: { 'cache-control': 'no-cache' } });
  if (!r.ok) throw new Error(`the handler answered ${r.status}`);
  const body = Buffer.from(await r.arrayBuffer());
  const sha = crypto.createHash('sha256').update(body).digest('hex');
  return { sha, v: sha.slice(0, 8) };
}

function selfTest() {
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oauth-pin-'));
  const v = 'b627e044';
  const cases = [
    ['src attribute, bare', `<script src="${HANDLER}"></script>`, false],
    ['variable assignment, bare', `(function(){var SRC="${HANDLER}",x=1})()`, false],
    ['template literal, bare', 'const u = `' + HANDLER + '`;', false],
    ['concatenated, bare', `var u="${HANDLER}"+q;`, false],
    ['src attribute, pinned', `<script src="${HANDLER}?v=${v}"></script>`, true],
    ['variable assignment, pinned', `(function(){var SRC="${HANDLER}?v=${v}",x=1})()`, true]
  ];
  let ok = 0;
  for (const [label, body, wantPass] of cases) {
    const sub = path.join(dir, label.replace(/[^a-z]+/gi, '-'));
    fs.mkdirSync(sub, { recursive: true });
    fs.writeFileSync(path.join(sub, 'index.html'), `<html><body>${body}</body></html>`);
    const { findings, seen } = scan(sub, v);
    const passed = wantPass ? findings.length === 0 : findings.length > 0;
    if (seen === 0) { console.log(`self-test ${label}: FAILED - the scanner did not even see the URL`); continue; }
    if (passed) { ok++; console.log(`self-test ${label}: ${wantPass ? 'accepted' : 'refused'}`); }
    else console.log(`self-test ${label}: FAILED - expected ${wantPass ? 'a pass' : 'a refusal'}, got ${findings.length} finding(s)`);
  }
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`${ok}/${cases.length} self-tests passed`);
  return ok === cases.length;
}

(async () => {
  const args = process.argv.slice(2);
  if (args.includes('--self-test')) process.exit(selfTest() ? 0 : 1);
  const rootIdx = args.indexOf('--root');
  const root = rootIdx >= 0 ? args[rootIdx + 1] : path.join(__dirname, '..', 'public');
  let pin;
  try { pin = await servedPin(); }
  catch (e) {
    console.log(`NOT MEASURED: ${HANDLER} could not be read (${e.message}), so no load was compared with the pin it must carry. The ship is blocked; this is not a pass.`);
    process.exit(78);
  }
  console.log(`served handler: sha256 ${pin.sha.slice(0, 16)}..., pin ?v=${pin.v}`);
  const { findings, seen } = scan(root, pin.v);
  if (seen === 0) {
    /* A scanner that found nothing is not a clean tree: FORGE loads this handler, so zero loads means the
       scan looked in the wrong place. Say that instead of passing. */
    console.log(`FAIL: no load of ${HOST} was found under ${root}, so nothing was compared. FORGE loads this handler; a scan that finds none is measuring the wrong tree.`);
    process.exit(1);
  }
  console.log(`${seen} load(s) of the handler, every one must carry ?v=${pin.v}`);
  for (const f of findings) console.log('FAIL ' + f);
  console.log(findings.length === 0 ? 'PASS every handler load carries the served pin' : `${findings.length} unpinned or stale load(s)`);
  process.exit(findings.length === 0 ? 0 : 1);
})();
