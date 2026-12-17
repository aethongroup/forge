// Gate for the deploy: a tree may not ship a document that names a commit other than the one
// being deployed. aethonforge.pages.dev served a page from f069528 next to a committed
// version.json still naming 4c96fa19, so the provenance table attributed a live site to a commit
// with no run behind it. Run in a checkout, at the commit about to be deployed.
//
//   node tests/check-provenance-docs.mjs            # HEAD
//   node tests/check-provenance-docs.mjs <sha>      # an explicit commit
//
// Exit: 0 the tree's documents agree with the commit, 1 they do not, 3 the commit could not be read.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
let sha = process.argv[2];
if (!sha) {
  try { sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(); }
  catch (e) {
    console.log('COULD-NOT-MEASURE  the commit being deployed :: git rev-parse HEAD failed in ' + root + ': ' + String(e.message).slice(0, 120));
    process.exit(3);
  }
}

const named = [];
for (const f of fs.readdirSync(pub)) {
  if (!f.endsWith('.json')) continue;
  let j;
  try { j = JSON.parse(fs.readFileSync(path.join(pub, f), 'utf8')); } catch { continue; }
  if (j && typeof j.source_commit === 'string') named.push([f, j.source_commit]);
}

if (!named.length) {
  console.log('PASS  no document in public/ claims a source_commit, so none can misattribute the deploy :: ' + sha.slice(0, 7));
  process.exit(0);
}
const wrong = named.filter(([, c]) => c !== sha);
if (wrong.length) {
  console.log('FAIL  every document naming a commit names the commit being deployed :: ' +
    JSON.stringify(wrong) + ' but the deploy is ' + sha);
  console.log('      A committed document cannot know the deploy commit. Write it from the deploy, or take the field out.');
  process.exit(1);
}
console.log('PASS  every document naming a commit names the commit being deployed :: ' + JSON.stringify(named));
process.exit(0);
