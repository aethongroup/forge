// Every served document that names a build must name the same build, and the same commit.
// aethonforge.pages.dev served a page built from f069528 (build.json said so) next to a
// version.json still naming 4c96fa19, a commit with no run behind it - so the provenance table
// attributed the live site to a commit that never deployed. This check is what catches that.
//
//   node tools/check-served-provenance.mjs --url https://aethonforge.pages.dev
//   node tools/check-served-provenance.mjs --tree public --commit "$GITHUB_SHA"
//
// Exit: 0 all agree, 1 any disagreement, 3 could not measure.
import fs from 'node:fs';
import path from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
let pass = 0, fail = 0, cant = 0;
const add = (req, v, detail) => { if (v === 'PASS') pass++; else if (v === 'FAIL') fail++; else cant++;
  console.log(v + '  ' + req + ' :: ' + detail); };

const get = async u => { const r = await fetch(u, { headers: { 'cache-control': 'no-cache' } });
  if (!r.ok) return { error: 'HTTP ' + r.status };
  const text = await r.text();
  try { return { json: JSON.parse(text) }; } catch { return { text }; } };

const url = arg('url'), tree = arg('tree'), commit = arg('commit');

const compare = (docs) => {
  const { page, build, version, commit } = docs;
  if (!build) {
    // In tree mode build.json does not exist yet: the deploy writes it. Judge only what the tree can know.
    add('R1 the served page is the build the deploy recorded', 'COULD-NOT-MEASURE', 'no build.json in the tree (the deploy writes it)');
    if (!version) { add('R2 the version document names the same commit', 'COULD-NOT-MEASURE', 'no version.json'); return; }
    if (!commit) { add('R2 the version document names the commit being deployed', 'COULD-NOT-MEASURE', 'no --commit given'); return; }
    add('R2 the version document names the commit being deployed', version.source_commit === commit ? 'PASS' : 'FAIL',
      'version.json ' + JSON.stringify(version.source_commit) + ' vs deploy ' + JSON.stringify(commit));
    add('R3 the version document names the same version', 'COULD-NOT-MEASURE', 'no build.json in the tree to compare against');
    return;
  }
  if (!page) add('R1 the served page names a build', 'COULD-NOT-MEASURE', 'no meta[name=build] in the page');
  else add('R1 the served page is the build the deploy recorded', page === build.id ? 'PASS' : 'FAIL',
    'page meta build ' + JSON.stringify(page) + ' vs build.json id ' + JSON.stringify(build.id));
  if (!version) { add('R2 the version document names the same commit', 'COULD-NOT-MEASURE', 'no version.json'); return; }
  add('R2 the version document names the same commit as the deployment', version.source_commit === build.source_commit ? 'PASS' : 'FAIL',
    'version.json ' + JSON.stringify(version.source_commit) + ' vs build.json ' + JSON.stringify(build.source_commit));
  add('R3 the version document names the same version', version.version === build.version ? 'PASS' : 'FAIL',
    'version.json ' + JSON.stringify(version.version) + ' vs build.json ' + JSON.stringify(build.version));
  if (docs.health === undefined) {
    add('R4 the health endpoint reports the build the deployment is', 'COULD-NOT-MEASURE', 'no /api/health to read');
  } else if (docs.health === null) {
    add('R4 the health endpoint reports the build the deployment is', 'COULD-NOT-MEASURE', '/api/health answered but named no build');
  } else {
    if (docs.healthSource !== 'build.json') console.log('note  /api/health carries no source marker, so the handler that reads build.json is not the one answering - a patch applied but not served looks exactly like this');
    add('R4 the health endpoint reports the build the deployment is', docs.health === build.id ? 'PASS' : 'FAIL',
      '/api/health says ' + JSON.stringify(docs.health) + ' while build.json id is ' + JSON.stringify(build.id) +
      ' - a surface that reports a build and is not checked will drift');
  }
  console.log('note  version.json build string ' + JSON.stringify(version.build) + ', build.json id ' + JSON.stringify(build.id) +
    (build.declared_difference ? ' (deploy recorded a declared difference: ' + JSON.stringify(build.declared_difference.before) + ' -> ' + JSON.stringify(build.declared_difference.after) + ')' : ''));
};

if (url) {
  const origin = url.replace(/\/$/, '');
  const [pageRes, buildRes, verRes, healthRes] = await Promise.all([get(origin + '/'), get(origin + '/build.json'), get(origin + '/version.json'), get(origin + '/api/health')]);
  const m = pageRes.text ? /name=["']build["']\s+content=["']([^"']+)["']/.exec(pageRes.text) : null;
  const health = healthRes.error ? undefined : (healthRes.json && typeof healthRes.json.build === 'string' ? healthRes.json.build : null);
  const healthSource = healthRes.json ? healthRes.json.source : undefined;
  compare({ page: m ? m[1] : null, build: buildRes.json, version: verRes.json, health, healthSource });
} else if (tree) {
  const dir = path.resolve(tree);
  const rd = f => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return null; } };
  const indexHtml = (() => { try { return fs.readFileSync(path.join(dir, 'index.html'), 'utf8'); } catch { return ''; } })();
  const m = /name=["']build["']\s+content=["']([^"']+)["']/.exec(indexHtml);
  const build = rd('build.json'), version = rd('version.json');
  compare({ page: m ? m[1] : null, build, version, commit });
  if (commit) {
    // The tree itself must not ship a document naming a commit other than the one being deployed.
    const named = [];
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.json')) continue;
      try { const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); if (j && typeof j.source_commit === 'string') named.push([f, j.source_commit]); } catch {}
    }
    const wrong = named.filter(([, c]) => c !== commit);
    add('R4 no file in the tree names a commit other than the one being deployed', wrong.length ? 'FAIL' : 'PASS',
      wrong.length ? JSON.stringify(wrong) + ' but the deploy is ' + commit : named.length + ' file(s) name ' + commit);
  }
} else {
  add('mode', 'COULD-NOT-MEASURE', 'pass --url <origin> or --tree <dir> [--commit <sha>]');
}

console.log('\n' + pass + ' pass, ' + fail + ' fail, ' + cant + ' could not measure');
process.exit(fail ? 1 : (cant ? 3 : 0));
