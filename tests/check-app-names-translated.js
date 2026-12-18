/* App names and descriptions must not be English wearing a translation's clothes.

   The app packs at public/i18n/apps/<lang>.json exist for all 97 languages and are what appND() reads
   (index.html:3500). The defect this gate catches is a pack that carries the key with the English text in
   the value - "Store": "Store" - so the resolver is correct and the reader still sees English. It was found
   on 2026-12-18 by check-langs.js, which reported one cell in Bosnian; the class behind it was 339 cells
   across 90 keys.

   THE LIST MAY ONLY SHRINK. tests/declared-untranslated.tsv names every cell that is still English today.
   A pass that fills one deletes its line. A cell that appears and is not on the list fails this gate, so a
   new product string arrives with a translation or with a deliberate line, never by silence. EGP and
   WhatsApp are loan terms and are never counted.

   Exit 0 green, 1 red. */
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const dir = path.join(root, 'public/i18n/apps');
const LOAN = new Set(['EGP', 'WhatsApp']);

const declared = new Set(
  fs.readFileSync(path.join(__dirname, 'declared-untranslated.tsv'), 'utf8')
    .split('\n').filter(l => l && !l.startsWith('#')).map(l => l.replace('\r', ''))
);

const found = new Set();
const packs = fs.readdirSync(dir).filter(f => f.endsWith('.json'));
for (const f of packs) {
  const c = f.replace(/\.json$/, '');
  let d;
  try { d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); }
  catch (e) { console.log('FAIL ' + c + ': pack does not parse - ' + e.message); process.exit(1); }
  for (const [k, v] of Object.entries(d)) {
    if (typeof v === 'string' && v.trim() === k.trim() && !LOAN.has(k)) found.add(c + '\t' + k);
  }
}

const added = [...found].filter(x => !declared.has(x)).sort();
const fixed = [...declared].filter(x => !found.has(x)).sort();

if (added.length) {
  console.log('FAIL ' + added.length + ' app-name cell(s) are English in a pack and not declared:');
  for (const a of added.slice(0, 20)) console.log('  ' + a.replace('\t', ' / ') + '  -> the value equals the key');
  if (added.length > 20) console.log('  ... and ' + (added.length - 20) + ' more');
  console.log('A new string needs its translation, or a line in tests/declared-untranslated.tsv saying why not.');
  process.exit(1);
}

console.log('app-name gate passed: ' + packs.length + ' packs, ' + found.size + ' declared English cells, none new');
if (fixed.length) {
  console.log('NOTE ' + fixed.length + ' declared cell(s) are now translated - delete their lines, the list may only shrink:');
  for (const f of fixed.slice(0, 10)) console.log('  ' + f.replace('\t', ' / '));
}
