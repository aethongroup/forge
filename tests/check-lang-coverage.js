// Every language the switcher offers must have a file the census reads. The UI census checks the packs that
// exist and says nothing about a language that has none, which is how Arabic went unchecked: it is served from
// an inline block inside index.html, so no file exists to compare. This gate closes that hole by reading the
// switcher's own list and the directory, and failing by name on any language in one and not the other.
const fs = require('fs'), path = require('path');
const root = process.argv[2] || '.';
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const m = html.match(/var SUPP='([^']+)'/);
if (!m) { console.log('NOT RUN: the switcher language list (SUPP) was not found in index.html, so coverage cannot be counted'); process.exit(78); }
const offered = m[1].split(',').map(s => s.trim()).filter(Boolean);
const dir = path.join(root, 'public/i18n');
const packs = new Set(fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)));
const missing = offered.filter(c => !packs.has(c));
const extra = [...packs].filter(c => !offered.includes(c));
console.log(`switcher offers ${offered.length} languages, ${packs.size} packs on disk`);
for (const c of missing) console.log(`  NO FILE: ${c} is offered by the switcher and has no public/i18n/${c}.json`);
for (const c of extra) console.log(`  ORPHAN: public/i18n/${c}.json is not a language the switcher offers`);
if (missing.length || extra.length) {
  console.log(`LANGUAGE COVERAGE FAILED: ${missing.length} offered language(s) with no file, ${extra.length} file(s) with no language`);
  process.exit(1);
}
console.log('LANGUAGE COVERAGE PASSED');
