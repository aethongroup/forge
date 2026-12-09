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

/* The document is a surface too. The inline en/ar blocks and the attributes around them are what a person
   reads before any pack loads, and a key-by-key check of public/i18n never looked at them: the greeting and
   the chat placeholder shipped with the name transliterated while every pack was clean. Two rules here:
   no Arabic transliteration of a product name anywhere in the document, and every inline Arabic value whose
   English counterpart names a product must still carry that name in Latin. */
(function () {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const TRANSLIT = { 'فورج': 'FORGE', 'داتوم': 'DATUM', 'كورتكس': 'CORTEX', 'بريزم': 'PRISM', 'لوسيد': 'LUCID', 'أوريون': 'ORION' };
  let inlineEntries = 0;
  for (const [word, name] of Object.entries(TRANSLIT)) {
    const n = (html.match(new RegExp(word, 'g')) || []).length;
    ok(n === 0, `index.html carries no transliteration of ${name} (found ${n})`);
  }
  const block = (lang) => {
    const i = html.indexOf(lang + ':{');
    if (i < 0) return null;
    let depth = 0, j = i + lang.length + 1;
    for (; j < html.length; j++) {
      if (html[j] === '{') depth++;
      else if (html[j] === '}') { depth--; if (depth === 0) break; }
    }
    const out = {};
    const re = /([A-Za-z_][A-Za-z0-9_]*):"([^"]*)"/g;
    let m; const src = html.slice(i, j + 1);
    while ((m = re.exec(src))) out[m[1]] = m[2];
    return out;
  };
  const en = block('en'), ar = block('ar');
  ok(!!en && !!ar, 'the inline English and Arabic blocks were both found');
  if (en && ar) {
    for (const k of Object.keys(en)) {
      if (!(k in ar)) continue;
      inlineEntries++;
      for (const name of NAMES) {
        if (!new RegExp('(^|[^A-Za-z])' + name + '([^A-Za-z]|$)', 'i').test(en[k])) continue;
        ok(new RegExp('(^|[^A-Za-z])' + name + '([^A-Za-z]|$)', 'i').test(ar[k]), `inline ar keeps "${name}" in Latin for key ${k}`);
      }
    }
  }
  /* The chrome moved to i18n/ar.json, so the inline blocks now hold only the twelve section labels that
     stay in the document by decision. The floor follows the corpus: ten inline keys, and the chrome is
     measured where it lives, with a 300-key floor on the Arabic pack so a shrunken pack cannot pass either. */
  /* The chrome has no exception list left: the twelve section labels moved into the packs too, so the
     inline Arabic block must now be empty. The floor moved with the corpus - the packs carry every string,
     and the count below is what proves it. */
  ok(inlineEntries === 0, `the document carries no inline Arabic chrome: ${inlineEntries} key(s) compared (must be 0)`);
  try {
    const arPack = JSON.parse(fs.readFileSync(path.join(DIR, 'ar.json'), 'utf8'));
    const n = Object.keys(arPack).length;
    ok(n >= 350, `i18n/ar.json carries the chrome: ${n} keys (floor 350)`);
    for (const [k, v] of Object.entries(arPack)) {
      for (const name of NAMES) {
        if (!new RegExp('(^|[^A-Za-z])' + name + '([^A-Za-z]|$)', 'i').test(k)) continue;
        if (!new RegExp('(^|[^A-Za-z])' + name + '([^A-Za-z]|$)', 'i').test(String(v))) bad.push('ar.json ' + k + ' lost "' + name + '"');
      }
    }
    ok(bad.length === 0, `the Arabic pack keeps every product name in Latin (${bad.length} value(s) did not)` + (bad.length ? ': ' + bad.slice(0, 3).join('; ') : ''));
  } catch (e) { ok(false, 'i18n/ar.json could not be read: ' + e.message); }
})();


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
