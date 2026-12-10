#!/usr/bin/env node
/* Arabic tracking guard.
 *
 * The rule (datumhq tools/arabic-tracking.md at 2daafb2a): any element whose text contains an Arabic
 * letter gets letter-spacing:normal inline, both signs, on load and whenever the DOM changes.
 *
 * This check renders the SAME page twice in real Chrome, from the product's own pageHtml() builder:
 *   before  public/index.html with the guard removed
 *   after   public/index.html as shipped
 * The CSS under test is the product's, not a fixture. Every number printed is
 * getComputedStyle().letterSpacing read out of that render.
 *
 * Four checks, the four from the rule, plus the source-level count that keeps the guard in all three
 * page builders:
 *   1  Arabic heading under positive tracking (luxe .12em) computes normal
 *   2  Arabic heading under negative tracking (default -.035em) computes normal
 *   3  an Arabic label painted after load computes normal
 *   4  the English equivalents keep their tracking, unchanged between before and after
 *
 * Exit 0 pass, 1 fail, 78 cannot run (with the reason printed).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');

const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'public');
const IDX = path.join(PUB, 'index.html');
const AR = /[\u0600-\u06FF]/;
const SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, OPTION: 1, BDI: 1 };

function notRun(why) { console.log('NOT RUN: ' + why); process.exit(78); }
function fail(why) { console.log('FAIL: ' + why); process.exitCode = 1; }

if (!fs.existsSync(IDX)) notRun('no public/index.html at ' + IDX);
const SRC = fs.readFileSync(IDX, 'utf8');

/* ---------- the source-level count: the guard must be in every page builder ---------- */
const sitesOf = (t) => (t.match(/\+ARTRACK\+/g) || []).length;
const hasGuard = (t) => /<script id="artrack">/.test(t);
const EXPECT_SITES = 3;

const sourceRows = [];
sourceRows.push(['guard script in the app shell head', hasGuard(SRC), true]);
sourceRows.push(['page builders carrying +ARTRACK+', sitesOf(SRC), EXPECT_SITES]);
/* prove the counter can fail: take one insertion away and it must read 2, not 3 */
sourceRows.push(['counter on a tree with one builder unguarded', sitesOf(SRC.replace('+ARTRACK+', '')), EXPECT_SITES - 1]);
sourceRows.push(['guard detector on a tree with the guard removed',
  hasGuard(SRC.split('\n').filter((l) => !l.startsWith('<script id="artrack">')).join('\n')), false]);

let sourceOk = true;
for (const [name, got, want] of sourceRows) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) sourceOk = false;
  console.log((ok ? 'ok   ' : 'FAIL ') + name + ': ' + JSON.stringify(got) + (ok ? '' : ' (expected ' + JSON.stringify(want) + ')'));
}
if (!sourceOk) {
  /* A tree with no guard is not "cannot run": it is the defect this check exists for. Say so and stop,
     rather than building a before render out of a tree that has nothing to remove. */
  fail('the guard is missing from at least one page builder, so some published pages would ship unguarded');
  process.exit(1);
}

/* ---------- two trees: the shipped one, and the same one with the guard taken out ---------- */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ar-track-'));
const beforeDir = path.join(tmp, 'before');
fs.cpSync(PUB, beforeDir, { recursive: true });
const beforeIdx = path.join(beforeDir, 'index.html');
let before = SRC.split('\n').filter((l) => !l.startsWith('<script id="artrack">')).join('\n');
const artrackLine = /var ARTRACK=\(function\(\)\{[^\n]*\n/;
if (!artrackLine.test(before)) notRun('cannot find the ARTRACK line to strip, so a before render cannot be built');
before = before.replace(artrackLine, 'var ARTRACK="";\n');
if (hasGuard(before) || !/var ARTRACK="";/.test(before)) notRun('the before tree still carries the guard; refusing to measure a fake before');
fs.writeFileSync(beforeIdx, before);

function serve(dir) {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/' || p === '') p = '/index.html';
    const f = path.join(dir, p);
    if (!f.startsWith(dir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('no'); }
    res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}

/* ---------- the render ---------- */
const PPT = process.env.PPT;
if (!PPT) notRun('PPT is not set (path to puppeteer-core)');
let puppeteer;
try { puppeteer = require(PPT); } catch (e) { notRun('cannot load puppeteer-core from PPT: ' + e.message); }
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
if (!fs.existsSync(CHROME)) notRun('no Chrome at ' + CHROME);

/* build the page with the app's own constructor: blankSec() and pageHtml() are the product's */
const BUILD = (style, lang) => {
  const L = lang;
  /* blankSec gives the placeholder shape; the headings are set the way the chat sets them, from text.
     (Its own placeholder titles are objects - see the note in the report - so they are not usable here.) */
  const hero = blankSec('hero', 0, null, L).sec, feat = blankSec('features', 3, null, L).sec, about = blankSec('about', 0, null, L).sec;
  hero.d.title = L === 'ar' ? 'مخبز النور' : 'Nour Bakery';
  feat.d.title = L === 'ar' ? 'لماذا نحن' : 'Why us';
  about.d.title = L === 'ar' ? 'من نحن' : 'About us';
  const secs = [hero, feat, about];
  const s = {
    name: L === 'ar' ? 'مخبز النور' : 'Nour Bakery',
    lang: L, col: '#a3e635', style: style, font: 'sans', rad: 'md', contact: '',
    type: 'bakery', desc: L === 'ar' ? 'مخبز حي' : 'A neighbourhood bakery',
    pages: [{ title: L === 'ar' ? 'الرئيسية' : 'Home', slug: 'index', secs: secs }]
  };
  return window.pageHtml(s, 0, false);
};

const MEASURE = (probe) => {
  const pick = (sel) => { const e = document.querySelector(sel); return e ? { ls: getComputedStyle(e).letterSpacing, txt: (e.textContent || '').trim().slice(0, 22) } : null; };
  const late = document.createElement('h2');
  late.textContent = probe;
  document.body.appendChild(late);
  return { h1: pick('h1'), brand: pick('nav b'), h2: pick('h2'), lateTagged: getComputedStyle(late).letterSpacing };
};
const SWEEP = () => {
  const bad = [];
  let arabic = 0;
  const SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, OPTION: 1, BDI: 1 };
  const ARX = /[\u0600-\u06FF]/;
  const els = document.querySelectorAll('*');
  for (let i = 0; i < els.length; i++) {
    const e = els[i];
    if (SKIP[e.tagName]) continue;
    if (!ARX.test(e.textContent || '')) continue;
    arabic++;
    const ls = getComputedStyle(e).letterSpacing;
    if (ls && ls !== 'normal' && parseFloat(ls) !== 0) bad.push(e.tagName.toLowerCase() + ' "' + (e.textContent || '').trim().slice(0, 18) + '" = ' + ls);
  }
  return { arabic, bad };
};

(async () => {
  const [srvBefore, srvAfter] = await Promise.all([serve(beforeDir), serve(PUB)]);
  const port = (s) => s.address().port;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const out = { before: {}, after: {} };
  try {
    for (const [name, base] of [['before', port(srvBefore)], ['after', port(srvAfter)]]) {
      const app = await browser.newPage();
      await app.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
      await app.goto('http://127.0.0.1:' + base + '/index.html', { waitUntil: 'load', timeout: 30000 });
      await app.waitForFunction('typeof window.pageHtml === "function" && typeof window.blankSec === "function"', { timeout: 20000 });
      /* 'ocean' is the look that maps to the luxe system, whose h1 tracking is +.12em (SYS at index.html:723);
         'dark' maps to aurora, whose h1 tracking is -.035em. Both signs, from the product's own tokens. */
      for (const [style, lang] of [['ocean', 'ar'], ['dark', 'ar'], ['dark', 'en']]) {
        const html = await app.evaluate(BUILD, style, lang);
        if (!/<html/i.test(html)) notRun('pageHtml returned no document for style="' + style + '" lang=' + lang);
        const p = await browser.newPage();
        await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
        await p.setContent(html, { waitUntil: 'load' });
        await new Promise((r) => setTimeout(r, 250));
        const m = await p.evaluate(MEASURE, lang === 'ar' ? 'مرحبا بكم في المخبز' : 'Fresh bread daily');
        if (style === 'ocean' && lang === 'ar') m.handback = await p.evaluate(() => {
          /* the third state: Arabic (marked, normal) -> English (mark cleared, sheet value back) -> Arabic again */
          const h = document.querySelector('h1');
          const read = () => ({ ls: getComputedStyle(h).letterSpacing, mark: h.getAttribute('data-ar-ls'), txt: h.textContent.trim().slice(0, 16) });
          const ar = h.textContent;
          const s1 = read();
          h.textContent = 'Nour Bakery';
          return new Promise((res) => setTimeout(() => {
            const s2 = read();
            h.textContent = ar;
            setTimeout(() => res({ s1, s2, s3: read() }), 150);
          }, 150));
        });
        await new Promise((r) => setTimeout(r, 300));
        m.late = await p.evaluate(() => { const h = document.querySelectorAll('h2'); return getComputedStyle(h[h.length - 1]).letterSpacing; });
        m.sweep = await p.evaluate(SWEEP);
        out[name][style + lang] = m;
        await p.close();
      }
      await app.close();
      /* Forge's own UI in Arabic: the guard is in the shell's head, so the same sweep applies there. */
      const shell = await browser.newPage();
      await shell.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
      await shell.evaluateOnNewDocument(() => { try { localStorage.setItem('forge-tl', 'ar'); } catch (e) {} });
      await shell.goto('http://127.0.0.1:' + base + '/index.html', { waitUntil: 'load', timeout: 30000 });
      await new Promise((r) => setTimeout(r, 1500));
      out[name].shell = await shell.evaluate(SWEEP);
      await shell.close();
    }
  } finally {
    await browser.close();
    srvBefore.close(); srvAfter.close();
  }

  const show = (m) => m ? m.ls + ' on "' + m.txt + '"' : 'absent';
  const rows = [
    ['1  Arabic h1, positive tracking (luxe .12em)', out.before.oceanar.h1, out.after.oceanar.h1, 'normal'],
    ['2  Arabic h1, negative tracking (aurora -.035em)', out.before.darkar.h1, out.after.darkar.h1, 'normal'],
    ['3  Arabic h2 painted after load', { ls: out.before.darkar.late, txt: 'مرحبا بكم' }, { ls: out.after.darkar.late, txt: 'مرحبا بكم' }, 'normal'],
  ];
  console.log('\nArabic (before -> after):');
  for (const [label, b, a, want] of rows) {
    const ok = a && a.ls === want;
    if (!ok) fail(label + ' computes ' + show(a) + ' after the guard, expected ' + want);
    console.log((ok ? 'ok   ' : 'FAIL ') + label + ': ' + show(b) + '  ->  ' + show(a));
  }
  const sb = out.before.darkar.sweep, sa = out.after.darkar.sweep;
  const sweepOk = sb.bad.length > 0 && sa.bad.length === 0;
  if (!sweepOk) fail('sweep over every Arabic element: before had ' + sb.bad.length + ' tracked, after has ' + sa.bad.length + ' (both must be non-zero then zero, or the render proved nothing)');
  console.log((sweepOk ? 'ok   ' : 'FAIL ') + '4  sweep, ' + sb.arabic + ' Arabic elements in the default-theme page: ' + sb.bad.length + ' tracked before, ' + sa.bad.length + ' after');
  if (sb.bad.length) console.log('     before: ' + sb.bad.slice(0, 6).join(' | '));
  console.log('     luxe page sweep: ' + out.before.oceanar.sweep.bad.length + ' tracked before, ' + out.after.oceanar.sweep.bad.length + ' after, and its h1 before: ' + (out.before.oceanar.h1||{}).ls + ' (positive sign)');

  console.log('\nEnglish (must be unchanged, and still tracked):');
  const enBefore = out.before.darken, enAfter = out.after.darken;
  const enPairs = [['h1', enBefore.h1, enAfter.h1], ['nav b', enBefore.brand, enAfter.brand], ['h2', enBefore.h2, enAfter.h2]];
  for (const [sel, b, a] of enPairs) {
    const tracked = b && b.ls !== 'normal' && parseFloat(b.ls) !== 0;
    const same = b && a && b.ls === a.ls;
    const ok = tracked && same;
    if (!ok) fail('English ' + sel + ' changed or lost its tracking: ' + show(b) + ' -> ' + show(a));
    console.log((ok ? 'ok   ' : 'FAIL ') + 'English ' + sel + ': ' + show(b) + '  ->  ' + show(a) + (same ? ' (unchanged)' : ' (CHANGED)'));
  }
  const enLate = enAfter.late;
  const enLateOk = enLate !== 'normal' && parseFloat(enLate) !== 0 && enBefore.late === enLate;
  console.log((enLateOk ? 'ok   ' : 'FAIL ') + 'English h2 painted after load keeps its tracking: ' + enLate);
  if (!enLateOk) fail('the pass reset an English label painted after load, so it is not testing the text');

  const hb = out.after.oceanar.handback;
  const hbOk = hb && hb.s1.ls === 'normal' && hb.s1.mark !== null && hb.s2.mark === null && hb.s2.ls !== 'normal' && parseFloat(hb.s2.ls) !== 0 && hb.s3.ls === 'normal' && hb.s3.mark !== null;
  if (!hbOk) fail('hand-back: ' + JSON.stringify(hb));
  console.log((hbOk ? 'ok   ' : 'FAIL ') + '5  hand-back on one element: Arabic ' + hb.s1.ls + ' (marked) -> English "' + hb.s2.txt + '" ' + hb.s2.ls + ' (mark cleared) -> Arabic ' + hb.s3.ls + ' (marked again)');

  const shB = out.before.shell, shA = out.after.shell;
  console.log('\nForge app shell, own UI in Arabic: ' + shB.arabic + ' Arabic elements, ' + shB.bad.length + ' tracked before, ' + shA.bad.length + ' after');
  if (shB.bad.length && shA.bad.length) fail('the app shell still tracks ' + shA.bad.length + ' Arabic element(s): ' + shA.bad.slice(0, 4).join(' | '));
  else if (!shB.bad.length) console.log('     nothing to fix there: no element of the shell carried Arabic with nonzero tracking in this render');

  const lines = 4;
  console.log('\n' + (process.exitCode ? 'FAILED' : 'PASS') + ': 5 Arabic checks (both signs, painted later, sweep, hand-back) + 4 English checks, measured in Chrome at 390x844 on pages built by pageHtml().');
  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => { console.log('FAIL: ' + (e && e.message || e)); process.exitCode = 1; });
