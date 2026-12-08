/* Brand-name gate for the dictionaries. Product names stay Latin in every language: the words around a
   name translate, the name does not. Three faults this catches, all seen in the wild:
   1. a transliterated name (CORTEX written in Cyrillic, Bengali, Hebrew...),
   2. the old company name still alive inside translated values (AETHON after the rename to DATUM),
   3. a pipeline emitting junk where a name should be, which shows up as a key that names a product whose
      value no longer contains it.
   It states the number of files and entries it looked at, so an empty corpus cannot pass. */
const fs = require('fs'), path = require('path');
const DIR = path.join(__dirname, '..', 'public', 'i18n');
const NAMES = ['FORGE', 'DATUM', 'CORTEX', 'PRISM', 'SENTRIX', 'LUCID', 'ORION', 'EON', 'REDLINE'];
/* languages that legitimately write in Cyrillic */
const CYR = /^(ru|uk|be|bg|mk|sr|kk|ky|tg|mn|ba|cv|tt|ab|os|ce|udm|sah)\.json$/;
let fails = 0, entries = 0, files = 0;
const ok = (c, m) => { console.log((c ? 'PASS' : 'FAIL') + ' ' + m); if (!c) fails++; };
const bad = [];

const fileList = fs.readdirSync(DIR).filter(f => f.endsWith('.json')).sort();
for (const f of fileList) {
  let d;
  try { d = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')); } catch (e) { ok(false, f + ': unreadable JSON'); continue; }
  files++;
  for (const k of Object.keys(d)) {
    const v = d[k];
    if (typeof v !== 'string') continue;
    entries++;
    for (const n of NAMES) {
      const inKey = new RegExp('(^|[^A-Za-z])' + n + '([^A-Za-z]|$)', 'i').test(k);
      if (!inKey) continue;
      /* the name must still be there in Latin letters. A case ending glued on is grammar, not
         transliteration ("Forgeu", "DATUMiin", "Forgelle"), so this is a substring test on the Latin
         letters: a Cyrillic or Bengali rendering cannot contain them, and junk cannot either. */
      if (v.toLowerCase().indexOf(n.toLowerCase()) < 0) {
        bad.push({ f, name: n, kind: 'missing/transliterated', key: k.slice(0, 70), value: v.slice(0, 90) });
      }
    }
    /* placeholder characters and script junk: a pipeline that emits them ships nonsense, and a name
       check alone cannot see it when the junk replaced an ordinary word */
    if (/[\uFFFD\uE000-\uF8FF]/.test(v)) bad.push({ f, name: '-', kind: 'placeholder char', key: k.slice(0, 70), value: v.slice(0, 90) });
    /* Cyrillic inside a language that does not write in Cyrillic */
    if (!CYR.test(f) && /[\u0400-\u04FF]/.test(v)) bad.push({ f, name: '-', kind: 'foreign script (Cyrillic)', key: k.slice(0, 70), value: v.slice(0, 90) });
    /* the old company name, except where it is part of Forge's own host */
    const old = /(^|[^A-Za-z])AETHON([^A-Za-z]|$)/i.exec(v.replace(/aethonforge\.[a-z.]*/gi, ''));
    if (old) bad.push({ f, name: 'AETHON', kind: 'old company name', key: k.slice(0, 70), value: v.slice(0, 90) });
  }
}

ok(files >= 96, 'dictionaries scanned: ' + files + ' files, ' + entries + ' entries (floor 96 files)');
ok(entries > 20000, 'entries scanned: ' + entries + ' (floor 20000)');
const missing = bad.filter(b => b.kind !== 'old company name');
const oldName = bad.filter(b => b.kind === 'old company name');
ok(missing.length === 0, 'every entry whose English names a product keeps that name in Latin (' + missing.length + ' bad)');
ok(oldName.length === 0, 'no translated value carries the old company name (' + oldName.length + ' bad)');
const junk = bad.filter(b => b.kind === 'placeholder char' || b.kind === 'foreign script (Cyrillic)');
ok(junk.length === 0, 'no placeholder characters and no foreign script in the wrong language (' + junk.length + ' bad)');
if (bad.length) {
  const byFile = {};
  bad.forEach(b => { byFile[b.f] = (byFile[b.f] || 0) + 1; });
  console.log('worst files: ' + Object.entries(byFile).sort((a, b) => b[1] - a[1]).slice(0, 8).map(x => x[0] + ':' + x[1]).join(' '));
  bad.slice(0, 6).forEach(b => console.log('  ' + b.f + ' [' + b.kind + '] ' + b.name + ' | ' + b.key + ' => ' + b.value));
}
console.log(fails ? ('BRAND NAME GATE FAILED: ' + fails) : 'brand name gate passed');
process.exit(fails ? 1 : 0);
