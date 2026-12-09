/* Desktop copy gate: the page the desktop ships must be the page forge main serves.

   aethongroup/forge/public/index.html is the only source. The desktop build fetches it at build time into
   work/app/index.html and packages that, so there is no second hand-kept copy to drift. Two things can
   still go wrong, and both are silent:
     1. the build fetches from a commit that is behind main, so the desktop wraps an old page;
     2. the built output is not the page that was fetched.
   This gate checks both against the same pin.

   Run: node tests/check-desktop-copy.mjs --pin <forge commit sha> [--built PATH]

   --pin is the forge commit the desktop build fetches from. Without it the gate reports NOT RUN (78)
   rather than inventing a pin. --built is the packaged output; when it is missing the gate checks the pin
   alone and says so, because a build output does not exist until someone builds it.

   Exit 0 = the pinned page and, when given, the built output are byte-identical to this worktree's page;
   1 = they are not; 78 = nothing was compared.

   The token this needs also lives in the vault, and renewing it there leaves the repo secret
   FORGE_ORG_READ_TOKEN silently dead. The symptom is NOT RUN, which reads as "the gate is broken" rather
   than "the token expired". The user's PAT renews on 1 January: re-set the secret in the same sitting. */
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';

const arg = n => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : null; };
const REPO = 'aethongroup/forge';
const PAGE = 'public/index.html';
const sha = b => createHash('sha256').update(b).digest('hex');
const n = x => (typeof x === 'number' ? x : x.length).toLocaleString('en-US');

const pin = arg('pin') || process.env.FORGE_PIN || '';
const builtPath = arg('built') || '';
const local = readFileSync(PAGE);

function notRun(why) { console.log('NOT RUN: ' + why); process.exit(78); }

if (!/^[0-9a-f]{7,40}$/.test(pin)) notRun('no --pin (a forge commit sha) was given, so there is nothing to compare against');

const tok = process.env.GITHUB_TOKEN || '';
if (!tok) notRun('no GITHUB_TOKEN and ' + REPO + ' is private, so the pinned page cannot be read');

const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${PAGE}?ref=${pin}`, {
  headers: { authorization: `token ${tok}`, accept: 'application/vnd.github+json', 'user-agent': 'forge-desktop-copy-gate' },
});
if (!r.ok) notRun('GitHub answered ' + r.status + ' for ' + PAGE + ' at ' + pin + ', so nothing was compared');
const j = await r.json();
if (!j.content) notRun('the API returned no content for ' + PAGE + ' at ' + pin);
const pinned = Buffer.from(j.content, 'base64');

const fails = [];
const a = sha(local), b = sha(pinned);

if (a !== b) {
  fails.push(`the pin ${pin} serves a page that is not main's: pinned ${n(pinned)} bytes sha256 ${b.slice(0, 16)}, main ${n(local)} bytes sha256 ${a.slice(0, 16)} (${local.length > pinned.length ? n(local.length - pinned.length) + ' bytes behind' : n(pinned.length - local.length) + ' bytes ahead'}). The desktop wraps whatever the pin serves, so it would ship an old page.`);
} else {
  console.log(`PASS the pin ${pin} carries exactly main's page (${n(local)} bytes, sha256 ${a.slice(0, 16)})`);
}

if (builtPath) {
  if (!existsSync(builtPath)) {
    console.log(`NOT RUN the built output ${builtPath} does not exist yet, so only the pin was checked`);
  } else {
    const built = readFileSync(builtPath);
    const c = sha(built);
    if (c !== b) fails.push(`the built output ${builtPath} is not the page fetched at the pin: built ${n(built)} bytes sha256 ${c.slice(0, 16)}, pinned ${n(pinned)} bytes sha256 ${b.slice(0, 16)}.`);
    else console.log(`PASS the built output ${builtPath} is byte-identical to the page at the pin (${n(built)} bytes, sha256 ${c.slice(0, 16)})`);
  }
} else {
  console.log('NOT RUN no --built path given, so the packaged output was not inspected');
}

if (fails.length) {
  console.log('FAIL the desktop copy gate');
  fails.forEach(f => console.log('     ' + f));
  console.log('     Fix by building from a pin that carries main, and by packaging the page the fetch produced. Never by hand-editing a copy.');
  process.exit(1);
}
console.log('desktop copy gate passed');
process.exit(0);
