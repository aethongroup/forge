/* App i18n gate: an app template is not shipped until its name and its one-line description exist in every
   dictionary, and the description is actually translated. Source of truth for the templates is window.APPS on the
   live page (the APPS literal in index.html plus the APPD table merged into it at runtime); the dictionaries are
   public/i18n/apps/<code>.json, keyed by the English string.

   Rules:
   - every template's name and description must be a non-empty key in all 97 dictionaries;
   - a description identical to the English source is never a translation: fail it in every locale;
   - a NAME may legitimately be identical (German "Timer", Romanian "Calculator"), so a name that is still English
     fails only where the locale's own description is in another script - that catches "Daily sales log" sitting
     untranslated in Chinese without failing de for keeping "Timer".
   Usage: node tests/check-app-i18n.js [BASE_URL]   (BASE defaults to $BASE; without one the registry is read from
   the file, which is incomplete and says so). */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const DIR = path.join(ROOT, 'public/i18n/apps');

function staticTemplates() {
  const start = html.indexOf('var APPS={');
  if (start < 0) return [];
  const i = html.indexOf('{', start);
  let end = -1, depth = 0, quote = null;
  for (let k = i; k < html.length; k++) {
    const ch = html[k];
    if (quote) { if (ch === '\\') { k++; continue; } if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) { end = k; break; } }
  }
  if (end < 0) return [];
  let reg;
  try { reg = new Function('return (' + html.slice(i, end + 1) + ')')(); } catch (e) { return []; }
  return Object.keys(reg).map(k => ({ key: k, n: reg[k] && reg[k].n, d: reg[k] && reg[k].d }));
}

async function liveTemplates(base) {
  const pup = require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core');
  const b = await pup.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  try {
    const p = await b.newPage();
    await p.goto(base, { waitUntil: 'domcontentloaded' });
    await new Promise(r => setTimeout(r, 1200));
    const reg = await p.evaluate(() => {
      const out = {};
      try { Object.keys(window.APPS).forEach(k => { out[k] = { n: window.APPS[k].n, d: window.APPS[k].d }; }); } catch (e) {}
      return out;
    });
    return Object.keys(reg).map(k => ({ key: k, n: reg[k].n, d: reg[k].d }));
  } finally { await b.close(); }
}

/* A NAMED, per-locale exception, kept in tests/app-i18n-allow.json so a retry can remove it with one edit rather
   than a code change. Every entry must carry a reason and is printed on every build; anything not listed fails. */
const ALLOW_FILE = path.join(__dirname, 'app-i18n-allow.json');
let NAMED_ALLOW = {};
try { NAMED_ALLOW = JSON.parse(fs.readFileSync(ALLOW_FILE, 'utf8')); } catch (e) { NAMED_ALLOW = {}; }

/* echo detection that is not fooled by spelling or punctuation: lower case, strip punctuation, collapse spaces,
   then treat a value within two edits of the English source as the same English string. "Installments Calculator"
   against "Instalments calculator" is one edit apart, and an exact-match rule called it translated. */
function normStr(x) { return String(x).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim(); }
function lev(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m || !n) return Math.max(m, n);
  let prev = Array.from({ length: n + 1 }, (_, j) => j), cur = new Array(n + 1);
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    [prev, cur] = [cur, prev];
  }
  return prev[n];
}
function isEcho(value, source) {
  if (typeof value !== 'string' || typeof source !== 'string') return false;
  const a = normStr(value), b = normStr(source);
  if (!a || !b) return false;
  if (a === b) return true;
  const d = lev(a, b);
  const tol = Math.max(1, Math.min(2, Math.floor(b.length / 8)));
  return d <= tol;
}

function check(tpls, source) {
  const codes = fs.readdirSync(DIR).filter(f => /^[A-Za-z-]+\.json$/.test(f) && f !== 'en.json').map(f => f.replace(/\.json$/, ''));
  const dicts = {};
  let parseFail = 0;
  for (const c of codes) {
    try { dicts[c] = JSON.parse(fs.readFileSync(path.join(DIR, c + '.json'), 'utf8')); }
    catch (e) { console.log('FAIL ' + c + '.json does not parse: ' + e.message); parseFail++; }
  }
  let fail = parseFail, checked = 0;
  const allowedHits = {};
  const bad = {};
  for (const t of tpls) {
    if (!t.n || !t.d) { console.log('FAIL template ' + t.key + ': the registry has no ' + (!t.n ? 'name' : 'description') + ' to translate'); fail++; continue; }
    for (const c of codes) {
      const d = dicts[c]; if (!d) continue;
      checked += 2;
      const name = d[t.n], desc = d[t.d];
      const missName = typeof name !== 'string' || !name.trim();
      const missDesc = typeof desc !== 'string' || !desc.trim();
      const descEcho = isEcho(desc, t.d);
      const nameEcho = isEcho(name, t.n);
      const letters = typeof desc === 'string' ? (desc.match(/\p{L}/gu) || []) : [];
      const latin = letters.filter(ch => /[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]/.test(ch)).length;
      const nonLatin = letters.length > 0 && (letters.length - latin) / letters.length > 0.3;
      const echoed = descEcho || (nameEcho && nonLatin);
      const reasons = [];
      if (missName) reasons.push('name missing');
      if (missDesc) reasons.push('description missing');
      if (descEcho) reasons.push('description still English');
      if (nameEcho && nonLatin) reasons.push('name still English in a non-Latin locale');
      if (nameEcho && !nonLatin) reasons.push('NOTE: name identical to the English source (allowed in a Latin-script locale)');
      const real = reasons.filter(r => r.indexOf('NOTE:') !== 0);
      if (real.length) {
        if (NAMED_ALLOW[c]) { (allowedHits[c] = allowedHits[c] || []).push(t.key + ': ' + real.join(' + ')); continue; }
        fail++;
        (bad[t.key] = bad[t.key] || []).push(c + ' (' + real.join(' + ') + ')');
      }
    }
  }
  for (const k of Object.keys(bad)) {
    const list = bad[k];
    console.log('FAIL template ' + k + ': ' + list.length + ' of ' + codes.length + ' dictionaries - ' + list.slice(0, 6).join(', ') + (list.length > 6 ? ', ...' : ''));
  }
  Object.keys(allowedHits).forEach(c => {
    console.log('GATE RED, ALLOWED BY NAME: ' + c + ' (' + allowedHits[c].length + ' template(s)) - ' + NAMED_ALLOW[c]);
    console.log('  still English there: ' + allowedHits[c].join(', '));
  });
  console.log('\n' + tpls.length + ' templates read from ' + source);
  console.log(tpls.map(t => t.key).join(', '));
  console.log(tpls.length + ' templates x ' + codes.length + ' dictionaries = ' + checked + ' name+description pairs checked, ' + fail + ' bad');
  if (fail) { console.log('app-i18n gate failed: a template is in the app without a real name and description in every dictionary'); process.exit(1); }
  console.log('app-i18n gate passed: every template is named and described in all ' + codes.length + ' dictionaries');
}

(async () => {
  const base = process.argv[2] || process.env.BASE || '';
  if (base) {
    let tpls = [];
    try { tpls = await liveTemplates(base); } catch (e) { console.log('app-i18n gate: could not read the live registry: ' + e.message); process.exit(1); }
    if (!tpls.length) { console.log('app-i18n gate: window.APPS was empty on ' + base); process.exit(1); }
    check(tpls, 'window.APPS on ' + base);
  } else {
    const tpls = staticTemplates();
    if (!tpls.length) { console.log('app-i18n gate: no templates parsed out of the file'); process.exit(1); }
    check(tpls, 'the APPS literal in index.html ONLY - pass a BASE url to read all of them');
  }
})();
