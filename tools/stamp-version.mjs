// Writes public/version.json from the deploy's own derivation, immediately before publishing.
// A committed version.json cannot know the commit it will be published in, so it goes stale and
// then misattributes the site - which is how aethonforge.pages.dev came to look like it was
// deployed from 4c96fa19. Run this in the deploy, at the commit being deployed:
//
//   BUILD_ID_PY=/path/to/tools/release/build-id.py node tools/stamp-version.mjs public "$GITHUB_SHA"
//
// The build id comes from the same derivation the deploy uses for build.json (build-id.py
// --from-tree), so the two documents cannot disagree. Exit: 0 written and read back, 1 refused,
// 3 the derivation could not run.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(process.argv[2] || 'public');
const commit = process.argv[3];
const product = process.argv[4] || 'forge';

const die = (code, msg) => { console.log((code === 3 ? 'COULD-NOT-MEASURE  ' : 'FAIL  ') + msg); process.exit(code); };

if (!commit) die(1, 'usage: node tools/stamp-version.mjs <public-dir> <commit> [product] - a version document with no commit is the bug this replaces');
if (!fs.existsSync(path.join(dir, 'index.html'))) die(1, dir + ' has no index.html, so it is not a web tree');
try { execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, stdio: 'pipe' }); }
catch (e) { die(3, dir + ' is not in a git work tree, so the id cannot be a fact about the committed bytes: ' + String(e.message).slice(0, 120)); }

// WHERE THE DERIVATION LIVES. build-id.py is the deploy's own tool and it lives in the repository that runs the
// deploy, not in this one: a copy here would be a second derivation that could drift from the one build.json is
// written with, and the whole point of this stamp is that the two documents cannot disagree. So the caller names
// it with BUILD_ID_PY, and the default is the path this tree would have if the tool ever moves in.
const buildIdPy = process.env.BUILD_ID_PY || path.join(here, 'release', 'build-id.py');
let id;
try {
  id = execFileSync('python3', [buildIdPy, product, '--from-tree', dir], { encoding: 'utf8' }).trim();
} catch (e) {
  const msg = (e.stdout || '') + (e.stderr || '') + e.message;
  if (/not in a git work tree/.test(msg)) die(3, 'build-id.py could not derive an id: ' + msg.trim().split('\n')[0]);
  die(1, 'build-id.py refused: ' + msg.trim().split('\n')[0]);
}
if (!/^v[0-9a-z]{6,}$/i.test(id)) die(1, 'the derivation gave ' + JSON.stringify(id) + ', which is not a build id');

const f = path.join(dir, 'version.json');
let doc = {};
try { doc = JSON.parse(fs.readFileSync(f, 'utf8')) || {}; } catch { doc = {}; }
const before = JSON.stringify(doc);
doc.product = doc.product || product;
doc.build = id;
doc.source_commit = commit;
fs.writeFileSync(f, JSON.stringify(doc, null, 2) + '\n');

const back = JSON.parse(fs.readFileSync(f, 'utf8'));
if (back.build !== id || back.source_commit !== commit) die(1, f + ' did not take the stamp: ' + JSON.stringify(back));
console.log('stamped  ' + path.relative(process.cwd(), f) + ' :: build ' + id + ', source_commit ' + commit +
  (before !== JSON.stringify(back) ? ' (changed)' : ' (already correct)'));
process.exit(0);
