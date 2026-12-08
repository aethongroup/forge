#!/usr/bin/env node
/* Applies proposed translations to public/i18n/<code>.json, refusing anything that is not a translation.
   The refusals exist now so the batch is one call later, and so a bad string is rejected before it can
   become the shipped interface.
   Usage: node scripts/i18n-apply.js --dry <candidates.json>   report only
          node scripts/i18n-apply.js <candidates.json>         apply the accepted values
   candidates.json: { "<lang>": { "<english key>": "<translation>" , ... }, ... } */
const fs = require('fs');
const path = require('path');
const DIR = path.join(__dirname, '..', 'public', 'i18n');

const PLACEHOLDER = /(\{\{[^}]*\}\}|\{[a-zA-Z0-9_]+\}|%[sd]|:[a-zA-Z_][a-zA-Z0-9_]*|\$\{[^}]*\})/g;
const BAD_WORDS = /\b(TODO|TBD|XXX|undefined|null|lorem ipsum)\b/i;
const SCRIPT = { ar: /[\u0600-\u06FF]/, fa: /[\u0600-\u06FF]/, ur: /[\u0600-\u06FF]/, he: /[\u0590-\u05FF]/,
  ru: /[\u0400-\u04FF]/, uk: /[\u0400-\u04FF]/, bg: /[\u0400-\u04FF]/, sr: /[\u0400-\u04FF]/,
  hi: /[\u0900-\u097F]/, mr: /[\u0900-\u097F]/, ne: /[\u0900-\u097F]/, bn: /[\u0980-\u09FF]/,
  pa: /[\u0A00-\u0A7F]/, gu: /[\u0A80-\u0AFF]/, ta: /[\u0B80-\u0BFF]/, te: /[\u0C00-\u0C7F]/,
  kn: /[\u0C80-\u0CFF]/, ml: /[\u0D00-\u0D7F]/, th: /[\u0E00-\u0E7F]/, lo: /[\u0E80-\u0EFF]/,
  my: /[\u1000-\u109F]/, ka: /[\u10A0-\u10FF]/, am: /[\u1200-\u137F]/, ko: /[\uAC00-\uD7AF]/,
  ja: /[\u3040-\u30FF\u4E00-\u9FFF]/, zh: /[\u4E00-\u9FFF]/, el: /[\u0370-\u03FF]/, hy: /[\u0530-\u058F]/ };
const LATIN = /[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]/;   /* Latin is always allowed: brands, names, numbers */
/* Product names stay Latin in every language, so a key that is only a brand legitimately comes back unchanged. */
const BRAND = /^(Forge|DATUM|AETHON|REDLINE|SENTRIX|EON|PRISM|LUCID|ORION|Mahdy)\b/;

function refusals(lang, key, value) {
  const out = [];
  if (typeof value !== 'string') return ['not a string'];
  const v = value.trim();
  if (!v) out.push('empty');
  if (v === key && !BRAND.test(key)) out.push('echo: identical to the English key');
  if (/\uFFFD/.test(value)) out.push('replacement character U+FFFD');
  if (BAD_WORDS.test(v)) out.push('placeholder text (' + (v.match(BAD_WORDS) || [])[0] + ')');
  const a = (key.match(PLACEHOLDER) || []).sort().join('|');
  const b = (v.match(PLACEHOLDER) || []).sort().join('|');
  if (a !== b) out.push('placeholder set differs: key [' + a + '] value [' + b + ']');
  const want = SCRIPT[lang];
  /* a brand name stays Latin in every language, so it is exempt from the script rule */
  if (want && !BRAND.test(v) && !BRAND.test(key)) {
    if (!want.test(v)) out.push('wrong script: no ' + lang + ' characters in the value');
  }
  return out;
}

/* A key does not count against a language when its English value is identical in at least 60% of the
   languages that carry every key. Those are the universal tokens - brand names, acronyms, "AI", "ON",
   "Desktop" - and a language is not incomplete for leaving them alone. The set is derived from the corpus
   on every run, never named by hand, so it follows the dictionaries as they change. */
const UNIVERSAL_SHARE = 0.60;
function universalKeys(dicts) {
  const langs = Object.keys(dicts);
  if (!langs.length) return new Set();
  const common = Object.keys(dicts[langs[0]]).filter(k => langs.every(l => k in dicts[l]));
  const uni = new Set();
  for (const k of common) {
    const same = langs.filter(l => dicts[l][k] === k).length;
    if (same / langs.length >= UNIVERSAL_SHARE) uni.add(k);
  }
  return uni;
}

function leftoverReport(dicts) {
  const uni = universalKeys(dicts);
  const rows = [];
  for (const [lang, dict] of Object.entries(dicts)) {
    if (lang === 'en') continue;
    const identicalAll = Object.keys(dict).filter(k => dict[k] === k);
    const strict = identicalAll.filter(k => !uni.has(k));
    rows.push({ lang, identical: strict.length, raw: identicalAll.length, universal: identicalAll.length - strict.length,
      of: Object.keys(dict).length, worst: strict.slice(0, 3) });
  }
  rows.sort((a, b) => b.identical - a.identical);
  rows.universalSet = [...uni];
  return rows;
}

function main() {
  const args = process.argv.slice(2);
  const dry = args.includes('--dry');
  const file = args.filter(a => !a.startsWith('--'))[0];
  if (!file) { console.log('usage: i18n-apply.js [--dry] <candidates.json>'); process.exit(2); }
  const cands = JSON.parse(fs.readFileSync(file, 'utf8'));
  let accepted = 0, refused = 0;
  for (const [lang, entries] of Object.entries(cands)) {
    const p = path.join(DIR, lang + '.json');
    const dict = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : {};
    const clean = {};
    for (const [key, value] of Object.entries(entries)) {
      if (!(key in dict)) { console.log('REFUSE ' + lang + ' unknown key: ' + key.slice(0, 60)); refused++; continue; }
      const bad = refusals(lang, key, value);
      if (bad.length) { console.log('REFUSE ' + lang + ' "' + String(value).slice(0, 40) + '": ' + bad.join('; ')); refused++; continue; }
      clean[key] = value; accepted++;
    }
    if (!dry && Object.keys(clean).length) fs.writeFileSync(p, JSON.stringify(Object.assign(dict, clean), null, 2) + '\n');
  }
  console.log((dry ? 'would apply ' : 'applied ') + accepted + ' value(s), refused ' + refused);
  if (process.env.LEFTOVER === '1') {
    const dicts = {};
    for (const f of fs.readdirSync(DIR).filter(x => x.endsWith('.json'))) {
      dicts[f.replace('.json', '')] = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
    }
    const rows = leftoverReport(dicts);
    console.log('universal tokens derived from the corpus (identical in >=60% of languages): ' + rows.universalSet.length +
      ' e.g. ' + rows.universalSet.slice(0, 8).join(' | '));
    console.log('untranslated (identical to English, universal tokens excluded), worst first:');
    rows.slice(0, 3).forEach(r => console.log('  ' + r.lang + ': ' + r.identical + ' of ' + r.of +
      ' (raw ' + r.raw + ', ' + r.universal + ' universal) e.g. ' + r.worst.join(' | ').slice(0, 80)));
    console.log('  languages with real leftovers: ' + rows.filter(r => r.identical > 0).length + ' of ' + rows.length);
  }
  process.exit(refused && !accepted ? 1 : 0);
}
if (require.main === module) main();
module.exports = { refusals, leftoverReport };
