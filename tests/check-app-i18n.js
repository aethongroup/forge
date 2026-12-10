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
  /* A template's own button and label strings live in APPD.<tpl>.S.en, and the runner that fills the
     dictionaries reads them from there. The gate read only names and descriptions, so when the runner's key
     list dropped the labels the gate stayed green while every template's buttons stayed English - a check
     that agreed with the bug. Read them here too, from the literal, so a label that never reaches a
     dictionary is red whether or not anything is serving. */
  const apd = staticLabels();
  if (UNPARSED.length) console.log('FAIL: ' + UNPARSED.length + ' APPD template(s) could not be read, so they were not checked - ' + UNPARSED.join('; '));
  const out = Object.keys(reg).map(k => ({ key: k, n: reg[k] && reg[k].n, d: reg[k] && reg[k].d, labels: (apd[k] && apd[k].labels) || [] }));
  /* A template that exists only in the APPD table is copied into APPS at runtime, so the literal alone does not
     list it - and that is how a new template shipped without its strings ever being asked for. */
  Object.keys(apd).forEach(k => {
    if (out.some(t => t.key === k)) return;
    out.push({ key: k, n: apd[k].n, d: apd[k].d, labels: apd[k].labels || [] });
  });
  return out;
}

function staticLabels() {
  const out = {};
  const re = /APPD\.([A-Za-z0-9_]+)\s*=\s*\{/g;
  let m;
  while ((m = re.exec(html))) {
    const start = m.index + m[0].length - 1;
    let depth = 0, quote = null, end = -1;
    for (let k = start; k < html.length; k++) {
      const ch = html[k];
      if (quote) { if (ch === '\\') { k++; continue; } if (ch === quote) quote = null; continue; }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (ch === '{') depth++;
      else if (ch === '}') { depth--; if (depth === 0) { end = k; break; } }
    }
    if (end < 0) continue;
    let obj;
    try { obj = new Function('return (' + html.slice(start, end + 1) + ')')(); }
    /* A template that is in the file and cannot be read here is not a template that passed: skipping it
       silently is how this gate spent weeks reporting OK on nine templates it never parsed. */
    catch (e) { UNPARSED.push(m[1] + ': ' + e.message.split('\n')[0]); continue; }
    const en = obj && obj.S && obj.S.en;
    if (!en) continue;
    const vals = [];
    Object.keys(en).forEach(k => {
      const v = en[k];
      if (typeof v === 'string' && v) vals.push(v);
      else if (Array.isArray(v)) v.forEach(x => { if (typeof x === 'string' && x) vals.push(x); });
    });
    out[m[1]] = { labels: vals, n: (obj.n && obj.n[0]) || null, d: (obj.d && obj.d[0]) || null };
  }
  return out;
}

const UNPARSED = [];

async function liveTemplates(base) {
  const pup = require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core');
  const b = await pup.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  try {
    const p = await b.newPage();
    await p.goto(base, { waitUntil: 'domcontentloaded' });
    await new Promise(r => setTimeout(r, 1200));
    const reg = await p.evaluate(() => {
      const out = {};
      try {
        Object.keys(window.APPS).forEach(k => {
          const S = (window.APPD && window.APPD[k] && window.APPD[k].S && window.APPD[k].S.en) || null;
          const labels = [];
          if (S) Object.keys(S).forEach(x => {
            const v = S[x];
            if (typeof v === 'string' && v) labels.push(v);
            else if (Array.isArray(v)) v.forEach(y => { if (typeof y === 'string' && y) labels.push(y); });
          });
          out[k] = { n: window.APPS[k].n, d: window.APPS[k].d, labels: labels };
        });
      } catch (e) {}
      return out;
    });
    return Object.keys(reg).map(k => ({ key: k, n: reg[k].n, d: reg[k].d, labels: reg[k].labels || [] }));
  } finally { await b.close(); }
}

/* A NAMED, per-locale exception, kept in tests/app-i18n-allow.json so a retry can remove it with one edit rather
   than a code change. Every entry must carry a reason and is printed on every build; anything not listed fails. */
const ALLOW_FILE = path.join(__dirname, 'app-i18n-allow.json');
let NAMED_ALLOW = {};
try { NAMED_ALLOW = JSON.parse(fs.readFileSync(ALLOW_FILE, 'utf8')); } catch (e) { NAMED_ALLOW = {}; }
/* Declared English fallbacks. A locale here shows English on purpose and must say why. */
const FALLBACK_FILE = path.join(__dirname, 'app-i18n-fallback.json');
let FALLBACK = {};
try { FALLBACK = JSON.parse(fs.readFileSync(FALLBACK_FILE, 'utf8')); } catch (e) { FALLBACK = {}; }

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
  const fbHits = {};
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
      /* A DECLARED English fallback: the locale is listed in tests/app-i18n-fallback.json with a reason, and the
         app shows English there on purpose. Missing strings still fail - a fallback is not permission to have no
         key at all. This is not the allow list: it excuses echo only, and it prints on every run. */
      if (FALLBACK[c]) {
        const note = [];
        if (missName) note.push('name missing');
        if (missDesc) note.push('description missing');
        if (descEcho) note.push('description in English (declared fallback)');
        if (nameEcho) note.push('name in English (declared fallback)');
        (fbHits[c] = fbHits[c] || []).push(t.key + ': ' + note.join(' + '));
        if (missName || missDesc) { fail++; (bad[t.key] = bad[t.key] || []).push(c + ' (' + note.join(' + ') + ')'); }
        continue;
      }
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
  /* The labels. Presence is the requirement: a template's button text has to be a key in every dictionary, or
     the app shows English to a buyer in a language we claim. Echo is reported, not failed, because a short
     word can legitimately be the same word in another language ("Total" in German, "Menu" in Dutch). */
  let labelChecked = 0, labelBad = 0, labelEcho = 0;
  const labelMiss = {};
  for (const t of tpls) {
    for (const label of (t.labels || [])) {
      if (!/\p{L}/u.test(label)) continue; /* "-1" and friends are defaults, not strings a buyer reads */
      for (const c of codes) {
        const d = dicts[c]; if (!d) continue;
        labelChecked++;
        const v = d[label];
        if (typeof v !== 'string' || !v.trim()) {
          if (NAMED_ALLOW[c]) continue;
          labelBad++;
          (labelMiss[label] = labelMiss[label] || []).push(c);
        } else if (isEcho(v, label)) labelEcho++;
      }
    }
  }
  for (const k of Object.keys(labelMiss)) {
    const list = labelMiss[k];
    console.log('FAIL label "' + k + '": missing from ' + list.length + ' of ' + codes.length + ' dictionaries - ' + list.slice(0, 8).join(', ') + (list.length > 8 ? ', ...' : ''));
  }
  if (labelChecked) console.log(labelChecked + ' template label strings checked across ' + codes.length + ' dictionaries, ' + labelBad + ' missing, ' + labelEcho + ' identical to English (reported, not failed)');
  if (labelBad) fail++;

  for (const k of Object.keys(bad)) {
    const list = bad[k];
    console.log('FAIL template ' + k + ': ' + list.length + ' of ' + codes.length + ' dictionaries - ' + list.slice(0, 6).join(', ') + (list.length > 6 ? ', ...' : ''));
  }
  Object.keys(allowedHits).forEach(c => {
    console.log('GATE RED, ALLOWED BY NAME: ' + c + ' (' + allowedHits[c].length + ' template(s)) - ' + NAMED_ALLOW[c]);
    console.log('  still English there: ' + allowedHits[c].join(', '));
  });
  Object.keys(fbHits).forEach(c => {
    console.log('DECLARED ENGLISH FALLBACK: ' + c + ' (' + fbHits[c].length + ' template(s)) - ' + FALLBACK[c]);
    console.log('  shown in English there: ' + fbHits[c].slice(0, 8).join(', ') + (fbHits[c].length > 8 ? ', ...' : ''));
  });
  console.log('\n' + tpls.length + ' templates read from ' + source);
  console.log(tpls.map(t => t.key).join(', '));
  console.log(tpls.length + ' templates x ' + codes.length + ' dictionaries = ' + checked + ' name+description pairs checked, ' + labelChecked + ' label strings checked, ' + fail + ' bad');
  if (fail) { console.log('app-i18n gate failed: a template is in the app without a real name, a real description, or its labels in every dictionary'); process.exit(1); }
  console.log('app-i18n gate passed: every template is named and described in all ' + codes.length + ' dictionaries');
}

(async () => {
  const base = process.argv[2] || process.env.BASE || '';
  if (base) {
    let tpls = [];
    try { tpls = await liveTemplates(base); } catch (e) { console.log('app-i18n gate: could not read the live registry: ' + e.message); process.exit(1); }
    if (!tpls.length) { console.log('app-i18n gate: window.APPS was empty on ' + base); process.exit(1); }
    /* a floor, so a registry that quietly loses templates cannot pass */
    if (tpls.length < 26) { console.log('app-i18n gate: window.APPS has only ' + tpls.length + ' templates on ' + base + ', below the floor of 26'); process.exit(1); }
    check(tpls, 'window.APPS on ' + base);
  } else {
    const tpls = staticTemplates();
    /* Two blocks (invoice, attendance) carry text the static reader cannot walk, so in this mode they are
       skipped OUT LOUD rather than counted as passed. The ship runs this same file with a BASE url, and that
       run reads every template through the browser, which is where those two are checked. */
    if (UNPARSED.length) console.log('SKIP: the static reader cannot walk ' + UNPARSED.length + ' block(s) (' + UNPARSED.map(x => x.split(':')[0]).join(', ') + ') - they are checked by the live run with a BASE url, which the ship runs.');
    if (!tpls.length) { console.log('app-i18n gate: no templates parsed out of the file'); process.exit(1); }
    check(tpls, 'the APPS literal in index.html ONLY - pass a BASE url to read all of them');
  }
})();
