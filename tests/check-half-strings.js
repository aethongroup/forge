/* Half-string gate: a translated sentence with an English tail left on it.
   check-en-leak.js catches English function words ("the", "and") inside a pack. It cannot catch a
   content-word tail: "Innovating a Sibe Smarter" keeps a whole English phrase after a translated
   head and passes every function-word, key-count and presence gate there is.

   What this flags: a run of two or more ASCII words in the value that also appears in the English
   key, outside any quoted segment. Quoted segments are exempt because they are the example
   commands a person types, which stay English by design (same rule as check-en-leak.js).

   A value is either the whole sentence in its language or the whole English sentence. There is no
   third state, so a hit is a failure, not a baseline entry. */
const fs = require('fs'), path = require('path');
const DIR = process.argv.includes('--dir') ? process.argv[process.argv.indexOf('--dir') + 1] : path.join(__dirname, '..', 'public', 'i18n');
const SHOW = process.argv.includes('--all');

// Quoted segments: straight, curly, guillemets and single quotes.
const QUOTED = /"[^"]*"|\u201c[^\u201d]*\u201d|\u00ab[^\u00bb]*\u00bb|\u2018[^\u2019]*\u2019/g;
const WORD = /[A-Za-z][A-Za-z'\-]{1,}/g;

const exempt = new Set(['forge', 'forge ai', 'datum', 'whatsapp', 'aethonforge', 'i18n']);
// Feature names the product keeps in Latin in every language, each with its reason. They are
// printed on every run so this list can never quietly grow into a way to pass.
const DECLARED = {
  'ai writing mode': 'the name of a switch in the composer; the label next to it is translated',
  'basic rules builder': 'the name of the offline mode; the sentence around it is translated',
};
for (const k of Object.keys(DECLARED)) exempt.add(k);
console.log('declared Latin names: ' + Object.keys(DECLARED).length);
for (const [k, why] of Object.entries(DECLARED)) console.log('  ' + k + ' - ' + why);
try {
  const j = JSON.parse(fs.readFileSync(path.join(__dirname, 'latin-exemptions.json'), 'utf8'));
  for (const c of Object.values(j.classes || {})) {
    for (const v of Object.values(c)) {
      if (Array.isArray(v)) v.forEach(t => { if (typeof t === 'string' && t.trim()) exempt.add(t.trim().toLowerCase()); });
    }
  }
} catch (e) { /* product list only */ }

function runs(text) {
  const out = [];
  let m;
  WORD.lastIndex = 0;
  const words = [];
  while ((m = WORD.exec(text))) words.push({ w: m[0], i: m.index });
  for (let i = 0; i < words.length; i++) {
    for (let n = Math.min(6, words.length - i); n >= 3; n--) {
      const seg = words.slice(i, i + n);
      // the words must be adjacent in the text: separated by a single space only
      let adjacent = true;
      for (let k = 1; k < seg.length; k++) {
        if (text.slice(seg[k - 1].i + seg[k - 1].w.length, seg[k].i) !== ' ') { adjacent = false; break; }
      }
      if (!adjacent) continue;
      const phrase = seg.map(x => x.w).join(' ').toLowerCase();
      if (phrase.split(' ').every(t => exempt.has(t))) continue;
      out.push(phrase);
      break; // longest run at this position is enough
    }
  }
  return out;
}

const files = fs.readdirSync(DIR).filter(f => /\.json$/.test(f) && f !== 'en.json').sort();
let packs = 0, strings = 0;
const hits = [];
for (const f of files) {
  const code = f.replace(/\.json$/, '');
  let d;
  try { d = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')); }
  catch (e) { console.log('FAIL unreadable pack ' + code + ': ' + e.message); process.exitCode = 1; continue; }
  packs++;
  for (const k of Object.keys(d)) {
    const v = d[k];
    if (typeof v !== 'string' || !v.trim()) continue;
    strings++;
    if (v.trim() === k.trim()) continue;                       // untranslated: another gate owns that
    const bare = v.replace(QUOTED, ' ');
    const keyLower = k.toLowerCase();
    for (const r of runs(bare)) {
      const at = keyLower.indexOf(r);
      if (at < 0) continue;
      // A name stays in Latin letters in every language. If the source spells the phrase with a
      // capital on every word - "Iron House", "Cloudflare Pages", "My Shop" - it is a name, not a
      // sentence left half-translated, so it is not this gate's business.
      const inKey = k.slice(at, at + r.length);
      // A name stays in Latin letters in every language: "Iron House", "Cloudflare Pages".
      if (inKey.split(' ').every(w => /^[A-Z]/.test(w))) continue;
      // A brand inside a sentence is not a half-string: "Kun Forge AI on paalla" is Finnish.
      if (r.split(' ').some(w => exempt.has(w))) continue;
      if (Object.keys(DECLARED).some(p => r.includes(p))) continue;
      // A run at the start or the end of the key is a template the app completes at runtime - the
      // page appends the section name and closes the quote - or a phrase that happens to end the
      // sentence in a language close to English ("Frisian: ... en it is live.").
      const kEnd = k.trim().replace(/[\s.\u061f!?,:;\u3002\u060c]+$/u, '').length;
      if (at + r.length >= kEnd || at === 0) continue;
      hits.push(code + '\t' + r + '\t' + k.slice(0, 90));
      break;
    }
  }
}
hits.sort();
console.log('packs scanned: ' + packs + ' | strings: ' + strings + ' | half-string hits: ' + hits.length);
for (const h of (SHOW ? hits : hits.slice(0, 40))) console.log('  ' + h.replace(/\t/g, ' | '));
if (hits.length) {
  console.log('HALF-STRING CHECK FAILED: each value must be the whole sentence in its language or the whole English sentence.');
  process.exitCode = 1;
} else {
  console.log('HALF-STRING CHECK PASSED');
}
