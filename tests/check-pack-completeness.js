// Every language pack must carry every key the English pack carries, and a value that is still the English
// string has to be a recorded decision rather than an accident.
//
// Why this exists: the check that was here counted keys in ar.json and en.json only, and said nothing about
// the other 96 packs. A pack that was missing twelve keys passed, because the gate never looked at it. That is
// the defect shape this file closes - a check that reports OK on a subject it never inspected.
//
// Two failures, both named by locale and key:
//   MISSING  - the pack has no value for a key en.json has (the runtime falls back to English silently)
//   ENGLISH  - the pack's value is the English string itself, and no allow entry says that is intended
//
// An allow entry is a decision with a reason, kept in tests/i18n-english-allow.json:
//   keys    - "<english key>": "<reason>"                 the string is the same in every language
//   locales - "<code>": { "<english key>": "<reason>" }    one language, one key
// A stale entry (an allow for a pair that no longer needs it) fails too, so the list cannot quietly rot.
//
// Strings are compared after NFC normalisation, so a decomposed Arabic or Devanagari string is not reported
// as different from its composed form.
const fs = require('fs'), path = require('path');

const root = process.argv[2] || '.';
const dir = path.join(root, 'public/i18n');
const ALLOW_FILE = path.join(__dirname, 'i18n-english-allow.json');
const NOT_RUN = (why) => { console.log('NOT RUN: ' + why); process.exit(78); };
const nfc = (s) => String(s).normalize('NFC');

if (!fs.existsSync(dir)) NOT_RUN('public/i18n does not exist, so there is no pack to read');
const files = fs.readdirSync(dir).filter(f => f.endsWith('.json'));
if (!files.includes('en.json')) NOT_RUN('public/i18n/en.json is missing, so there is no reference to compare against');
let en;
try { en = JSON.parse(fs.readFileSync(path.join(dir, 'en.json'), 'utf8')); }
catch (e) { NOT_RUN('public/i18n/en.json is not valid JSON (' + e.message + ')'); }
const enKeys = Object.keys(en).filter(k => k !== '_meta');
if (enKeys.length < 300) NOT_RUN('en.json carries only ' + enKeys.length + ' keys, which is too few to be the real reference');
const packs = files.filter(f => f !== 'en.json');
if (packs.length < 90) NOT_RUN('only ' + packs.length + ' packs are present, which is fewer than the 90 this gate needs to be meaningful');

let allow = { keys: {}, locales: {} };
if (fs.existsSync(ALLOW_FILE)) {
  try { allow = JSON.parse(fs.readFileSync(ALLOW_FILE, 'utf8')); }
  catch (e) { NOT_RUN('tests/i18n-english-allow.json is not valid JSON (' + e.message + ')'); }
}
const GLOBAL = allow.keys || {};
const LOCAL = allow.locales || {};
const used = new Set();

const rows = [];
const missing = [], english = [];
for (const f of packs) {
  const code = f.slice(0, -5);
  let pack;
  try { pack = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); }
  catch (e) { rows.push([code, 'BAD JSON', e.message.slice(0, 60)]); missing.push(code + ': unreadable pack'); continue; }
  let miss = 0, eng = 0, excused = 0;
  for (const k of enKeys) {
    const has = Object.prototype.hasOwnProperty.call(pack, k);
    const exc = (GLOBAL[k] !== undefined) || ((LOCAL[code] || {})[k] !== undefined);
    if (exc) used.add(k + '\u0000' + code), used.add(k + '\u0000*');
    if (!has) {
      miss++;
      if (exc) excused++;
      else missing.push(code + ' MISSING ' + JSON.stringify(k));
      continue;
    }
    if (nfc(pack[k]) === nfc(k)) {
      eng++;
      if (exc) excused++;
      else english.push(code + ' ENGLISH ' + JSON.stringify(k));
    }
  }
  rows.push([code, String(Object.keys(pack).length), 'missing ' + miss, 'english ' + eng, excused ? 'excused ' + excused : '']);
}

const stale = [];
for (const k of Object.keys(GLOBAL)) {
  let seen = false;
  for (const f of packs) if (used.has(k + '\u0000' + f.slice(0, -5))) seen = true;
  if (!seen) stale.push('keys[' + JSON.stringify(k) + ']');
}
for (const code of Object.keys(LOCAL)) for (const k of Object.keys(LOCAL[code])) {
  if (!used.has(k + '\u0000' + code)) stale.push('locales[' + JSON.stringify(code) + '][' + JSON.stringify(k) + ']');
  if (!String(LOCAL[code][k] || '').trim()) stale.push('locales[' + JSON.stringify(code) + '][' + JSON.stringify(k) + '] has no reason');
}
for (const k of Object.keys(GLOBAL)) if (!String(GLOBAL[k] || '').trim()) stale.push('keys[' + JSON.stringify(k) + '] has no reason');

for (const r of rows) console.log('  ' + r.join('  '));
console.log('PACK COMPLETENESS: ' + packs.length + ' packs against ' + enKeys.length + ' English keys (NFC-normalised comparison)');
if (missing.length) { console.log('  MISSING ' + missing.length + ' key(s) with no allow entry:'); for (const m of missing.slice(0, 40)) console.log('    ' + m); if (missing.length > 40) console.log('    ... and ' + (missing.length - 40) + ' more'); }
if (english.length) { console.log('  ENGLISH ' + english.length + ' value(s) identical to English with no allow entry:'); for (const m of english.slice(0, 40)) console.log('    ' + m); if (english.length > 40) console.log('    ... and ' + (english.length - 40) + ' more'); }
if (stale.length) { console.log('  STALE ' + stale.length + ' allow entr(y/ies) that excuse nothing now:'); for (const s of stale.slice(0, 40)) console.log('    ' + s); }

const bad = missing.length + english.length + stale.length;
if (bad) { console.log('PACK COMPLETENESS FAILED: ' + missing.length + ' missing, ' + english.length + ' unexplained English, ' + stale.length + ' stale allow'); process.exit(1); }
console.log('PACK COMPLETENESS PASSED');
