/* Desktop copy gate: FORGE's page exists once, and the desktop build copies it.

   aethongroup/forge/public/index.html is the only source. aethon-desktop keeps a packaged copy at
   forge-desk-src/app/index.html, and two hand-maintained copies of one page is the same shape as two
   declarations of one function: whichever is edited second wins silently and nobody can say which one
   shipped. This gate makes that divergence a red build instead of a mystery six weeks later.

   Run: node tests/check-desktop-copy.mjs [--remote-file PATH]
     with no flags it reads the desktop copy from GitHub with GITHUB_TOKEN (the API refuses anonymous
     reads of a private repo, which is the honest reason to report NOT RUN rather than PASS).
   Exit 0 = the two files are byte-identical; 1 = they diverge, with both hashes and sizes;
   78 = the desktop copy could not be read, so nothing was compared. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const REPO = 'aethongroup/aethon-desktop';
const PATH = 'forge-desk-src/app/index.html';
const SOURCE = 'public/index.html';
const sha = b => createHash('sha256').update(b).digest('hex');

const argFile = (() => { const i = process.argv.indexOf('--remote-file'); return i > 0 ? process.argv[i + 1] : null; })();

const local = readFileSync(SOURCE);
let remote = null, how = '';

if (argFile) {
  remote = readFileSync(argFile);
  how = 'file ' + argFile;
} else {
  // This token lives in two places: the vault copy the CI agent pushes with, and the repo secret
  // FORGE_ORG_READ_TOKEN that supplies this env var. Renewing it in one place leaves the other silently
  // dead, and the symptom here is NOT RUN, which everyone reads as "the gate is broken" rather than
  // "the token expired". The user's PAT renews on 1 January: re-set the repo secret in the same sitting.
  const tok = process.env.GITHUB_TOKEN || '';
  if (!tok) {
    console.log('NOT RUN: no GITHUB_TOKEN, and the desktop repo is private, so the copy cannot be read');
    process.exit(78);
  }
  const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${PATH}`, {
    headers: { authorization: `token ${tok}`, accept: 'application/vnd.github+json', 'user-agent': 'forge-desktop-copy-gate' },
  });
  if (!r.ok) {
    console.log('NOT RUN: GitHub answered ' + r.status + ' for ' + REPO + '/' + PATH + ' - nothing was compared');
    process.exit(78);
  }
  const j = await r.json();
  if (!j.content) {
    console.log('NOT RUN: ' + REPO + '/' + PATH + ' has no content in the API answer');
    process.exit(78);
  }
  remote = Buffer.from(j.content, 'base64');
  how = REPO + '/' + PATH;
}

const a = sha(local), b = sha(remote);
if (a === b) {
  console.log('PASS the desktop copy is byte-identical to ' + SOURCE + ' (' + local.length + ' bytes, ' + a.slice(0, 16) + ')');
  console.log('desktop copy gate passed');
  process.exit(0);
}

console.log('FAIL the desktop copy has drifted from the source of truth');
console.log('     source of truth: ' + SOURCE + ' - ' + local.length + ' bytes, sha256 ' + a.slice(0, 16));
console.log('     desktop copy:    ' + how + ' - ' + remote.length + ' bytes, sha256 ' + b.slice(0, 16));
console.log('     ' + (remote.length < local.length ? 'The desktop copy is ' + (local.length - remote.length) + ' bytes behind.' : 'The desktop copy is ' + (remote.length - local.length) + ' bytes ahead.'));
console.log('     Fix by regenerating the desktop copy from ' + SOURCE + ' at build time, or by copying it over. Never by hand-editing the copy.');
console.log('desktop copy gate failed');
process.exit(1);
