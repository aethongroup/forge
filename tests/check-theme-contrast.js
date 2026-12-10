#!/usr/bin/env node
/* Theme contrast gate: the five named themes are measured, not asserted - and the measurement is made
 * to fail before its green is trusted.
 *
 * The rule (v9 merge, 2026-12-10): a theme is a palette, and a palette that makes text hard to read is
 * not a look, it is a defect. So every named theme has to clear WCAG AA on its OWN colours, read out of
 * a page Chrome actually rendered from the product's own pageHtml() builder:
 *   body text      the page's --fg on the page's own background      floor 4.5:1
 *   muted text     .sub, the hero subtitle                            floor 4.5:1
 *   card text      a paragraph inside a features card or row          floor 4.5:1
 *   accent text    the price in the pricing card                      floor 3.0:1 (42px bold = large text)
 *   nav link       a nav link over the nav's translucent background   floor 4.5:1
 * A theme that misses its floor is named with the ratio it got, and the run fails. There is no baseline
 * file, no allow-list and no ALLOW_RED for this gate: a theme either measures or it does not ship.
 *
 * Three of the probes sit on colours with alpha (aurora's card is rgba(255,255,255,.055), the nav is
 * rgba(255,255,255,.6), muted text is rgba(...)) so the measurement composites them over what is
 * actually behind them: a raw read of rgba(...,.68) against the page background reports a number for a
 * colour that is not on screen.
 *
 * Two things are proved before the green is believed:
 *   1  the arithmetic: black on white must read 21.00, #999999 on white must read 2.85 and must come
 *      out below the floor, and half-transparent black over white must composite like #808080.
 *   2  the gate itself: the whole run is repeated against a copy of the site whose sunset muted colour
 *      has been darkened past the floor. That run must go red AND name sunset. If it does not, this
 *      check cannot fail, and a green from it would mean nothing.
 *
 * Exit 0 pass, 1 fail, 78 cannot run (no Chrome, no puppeteer, no builder on the page).
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'public');
const IDX = path.join(PUB, 'index.html');
const PPT = process.env.PPT || '/tmp/forge/t/node_modules/puppeteer-core';
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';

/* the five themes this gate exists for, and the five systems they are drawn by */
const THEMES = ['forest', 'midnight', 'rose', 'mono', 'sunset'];
const SYSTEMS = ['dark', 'light', 'bold', 'warm', 'ocean'];
const FLOOR_BODY = 4.5;
const FLOOR_LARGE = 3.0;
/* the mutation the can-it-fail run applies: sunset's muted text taken down to a quarter opacity */
const MUTATE_FROM = 'mut:"rgba(253,243,236,.74)"';
const MUTATE_TO = 'mut:"rgba(253,243,236,.22)"';
/* the second mutation: put the price back on the raw accent, which is what the light systems shipped
   before this change, so the accent fix has its own proof that it is doing something */
const MUTATE2_FROM = '.pc .pr{font:"+t.hw+" 42px "+t.hf+";color:"+t.acTx+";';
const MUTATE2_TO = '.pc .pr{font:"+t.hw+" 42px "+t.hf+";color:"+A+";';

function notRun(why) { console.log('NOT RUN: ' + why); process.exit(78); }
function fail(why) { console.log('FAIL: ' + why); process.exitCode = 1; }

if (!fs.existsSync(IDX)) notRun('no public/index.html at ' + IDX);

/* ---------- the measurement, on colours read out of Chrome ---------- */
function lum(c) {
  const f = (v) => { v = v / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
}
function ratio(a, b) {
  const x = lum(a), y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/* a colour with alpha is not a colour on screen: put it over what is behind it first */
function over(fg, bg, a) {
  const t = a === undefined ? 1 : a;
  return [fg[0] * t + bg[0] * (1 - t), fg[1] * t + bg[1] * (1 - t), fg[2] * t + bg[2] * (1 - t)];
}
function floorFor(size, weight) {
  const large = size >= 24 || (size >= 18.66 && weight >= 700);
  return large ? FLOOR_LARGE : FLOOR_BODY;
}
const near = (got, want, tol) => Math.abs(got - want) <= tol;

/* ---------- 1. prove the arithmetic can read, and can fail ---------- */
const selfTests = [
  ['black on white reads 21.00', ratio([0, 0, 0], [255, 255, 255]), 21.0],
  ['#999999 on white reads 2.85', ratio([153, 153, 153], [255, 255, 255]), 2.85],
  ['#999999 on white comes out below the 4.5 floor', ratio([153, 153, 153], [255, 255, 255]) < FLOOR_BODY, true],
  ['half-transparent black over white composites like #808080',
    ratio(over([0, 0, 0], [255, 255, 255], 0.5), [255, 255, 255]), ratio([128, 128, 128], [255, 255, 255])]
];
let instrumentOk = true;
for (const [name, got, want] of selfTests) {
  const ok = typeof want === 'boolean' ? got === want : near(got, want, 0.05);
  if (!ok) instrumentOk = false;
  console.log((ok ? 'ok   ' : 'FAIL ') + 'instrument: ' + name + ' (' + (typeof got === 'number' ? got.toFixed(2) : got) + ')');
}
if (!instrumentOk) {
  console.log('FAIL: the arithmetic is wrong, so nothing below is a statement about a theme');
  process.exit(1);
}

let pup;
try { pup = require(PPT); } catch (e) { notRun('cannot load puppeteer-core from ' + PPT + ': ' + e.message); }
if (!fs.existsSync(CHROME)) notRun('no Chrome at ' + CHROME);

function serve(dir) {
  return new Promise((res) => {
    const s = http.createServer((req, rq) => {
      const u = decodeURIComponent(req.url.split('?')[0]);
      const f = path.join(dir, u === '/' ? 'index.html' : u);
      if (!f.startsWith(dir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rq.writeHead(404); return rq.end('no'); }
      const ext = path.extname(f);
      const type = ext === '.html' ? 'text/html; charset=utf-8' : ext === '.js' ? 'text/javascript' : ext === '.json' ? 'application/json' : ext === '.woff2' ? 'font/woff2' : ext === '.svg' ? 'image/svg+xml' : 'application/octet-stream';
      rq.writeHead(200, { 'content-type': type });
      fs.createReadStream(f).pipe(rq);
    });
    s.listen(0, '127.0.0.1', () => res(s));
  });
}

/* build a page with the app's own constructor, then read the colours the browser computed */
const BUILD = (style, lang) => {
  const L = lang;
  const hero = blankSec('hero', 0, null, L).sec;
  const feat = blankSec('features', 3, null, L).sec;
  const price = blankSec('pricing', 3, null, L).sec;
  const about = blankSec('about', 0, null, L).sec;
  hero.d.title = L === 'ar' ? 'مخبز النور' : 'Nour Bakery';
  feat.d.title = L === 'ar' ? 'لماذا نحن' : 'Why us';
  price.d.title = L === 'ar' ? 'الأسعار' : 'Pricing';
  about.d.title = L === 'ar' ? 'من نحن' : 'About us';
  const s = {
    name: L === 'ar' ? 'مخبز النور' : 'Nour Bakery',
    lang: L, col: '', style: style, font: 'sans', rad: 'md', contact: '',
    type: 'bakery', desc: L === 'ar' ? 'مخبز حي' : 'A neighbourhood bakery',
    pages: [{ title: L === 'ar' ? 'الرئيسية' : 'Home', slug: 'index', secs: [hero, feat, price, about] }]
  };
  /* col empty on purpose: the theme's own accent has to be the one measured, not a colour handed in */
  return window.pageHtml(s, 0, false);
};

const MEASURE = () => {
  const num = (v) => {
    const m = String(v).match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(/[,\s/]+/).filter(Boolean).map(parseFloat);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  /* what is actually behind this element: composite every ancestor background from the outside in */
  const bgOf = (el) => {
    const chain = [];
    let e = el;
    while (e && e.nodeType === 1) {
      const c = num(getComputedStyle(e).backgroundColor);
      if (c && c.a > 0) chain.push(c);
      if (c && c.a >= 0.999) break;
      e = e.parentElement;
    }
    let base = { r: 255, g: 255, b: 255 };
    for (let i = chain.length - 1; i >= 0; i--) {
      const c = chain[i];
      base = { r: c.r * c.a + base.r * (1 - c.a), g: c.g * c.a + base.g * (1 - c.a), b: c.b * c.a + base.b * (1 - c.a) };
    }
    return [base.r, base.g, base.b];
  };
  const probe = (sel, required) => {
    const el = document.querySelector(sel);
    if (!el) return { sel: sel, missing: true, required: !!required };
    const cs = getComputedStyle(el);
    const fg = num(cs.color);
    if (!fg) return { sel: sel, unreadable: true, required: !!required, raw: cs.color };
    return {
      sel: sel, missing: false, required: !!required,
      fg: [fg.r, fg.g, fg.b], alpha: fg.a,
      bg: bgOf(el),
      size: parseFloat(cs.fontSize) || 16,
      weight: parseInt(cs.fontWeight, 10) || 400,
      text: (el.textContent || '').trim().slice(0, 24)
    };
  };
  return {
    pageBg: bgOf(document.body),
    probes: [
      probe('body', true),
      probe('.hero .sub', true),
      /* features render as cards in some systems and rows in others (editorial and luxe build .frw),
         so this probe follows the markup the system actually built */
      probe('.fc p, .frw p', true),
      probe('.pc .pr', true),
      probe('nav .l a', false)
    ]
  };
};

/* ---------- one whole run against one copy of the site ---------- */
async function runAgainst(browser, dir, label) {
  const srv = await serve(dir);
  const base = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const out = { label: label, rows: [], bad: 0, measured: 0, skipped: 0, systemBelow: 0, noThemes: false };
  try {
    const app = await browser.newPage();
    await app.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await app.goto(base, { waitUntil: 'load', timeout: 30000 });
    await app.waitForFunction('typeof window.pageHtml === "function" && typeof window.blankSec === "function"', { timeout: 20000 });
    const names = await app.evaluate(() => (typeof window.THEMES === 'object' && window.THEMES) ? Object.keys(window.THEMES) : []);
    if (!names.length) { out.noThemes = true; return out; }
    out.absent = THEMES.filter((t) => names.indexOf(t) < 0);
    out.palettes = await app.evaluate(() => {
      const o = {};
      Object.keys(window.THEMES).forEach((k) => { const t = window.THEMES[k]; o[k] = { sys: t.sys, bg: t.bg, fg: t.fg, mut: t.mut, card: t.card, acc: t.acc }; });
      return o;
    });

    for (const style of THEMES.concat(SYSTEMS)) {
      const html = await app.evaluate(BUILD, style, 'en');
      if (!/<html/i.test(html)) { out.rows.push({ style: style, isTheme: THEMES.indexOf(style) >= 0, ok: false, cells: [{ name: 'build', why: 'pageHtml returned no document' }] }); out.bad++; continue; }
      const p = await browser.newPage();
      await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
      await p.setContent(html, { waitUntil: 'load' });
      await new Promise((r) => setTimeout(r, 200));
      const m = await p.evaluate(MEASURE);
      const isTheme = THEMES.indexOf(style) >= 0;
      const row = { style: style, isTheme: isTheme, pal: out.palettes[style] || null, cells: [], ok: true };
      for (const pr of m.probes) {
        if (pr.missing) {
          if (pr.required) { row.ok = false; out.bad++; row.cells.push({ name: pr.sel, why: 'MISSING: the page has no ' + pr.sel + ', so this text could not be measured' }); }
          else { out.skipped++; row.cells.push({ name: pr.sel, skip: 'the page has no ' + pr.sel + ' in this build, so this probe was skipped out loud' }); }
          continue;
        }
        if (pr.unreadable) { row.ok = false; out.bad++; row.cells.push({ name: pr.sel, why: 'UNREADABLE colour ' + pr.raw }); continue; }
        const fg = pr.alpha < 1 ? over(pr.fg, pr.bg, pr.alpha) : pr.fg;
        const r = ratio(fg, pr.bg);
        const floor = floorFor(pr.size, pr.weight);
        const pass = r >= floor;
        out.measured++;
        if (!pass) { row.ok = false; if (isTheme) out.bad++; else out.systemBelow++; }
        row.cells.push({ name: pr.sel, ratio: r, floor: floor, pass: pass, size: pr.size, weight: pr.weight, text: pr.text });
      }
      out.rows.push(row);
      await p.close();
    }

    /* one Arabic build, to show the palette does not change with direction */
    const arHtml = await app.evaluate(BUILD, 'forest', 'ar');
    if (/<html/i.test(arHtml)) {
      const p = await browser.newPage();
      await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
      await p.setContent(arHtml, { waitUntil: 'load' });
      await new Promise((r) => setTimeout(r, 200));
      const m = await p.evaluate(MEASURE);
      const body = m.probes[0];
      const fg = body.alpha < 1 ? over(body.fg, body.bg, body.alpha) : body.fg;
      out.arabic = ratio(fg, body.bg);
      if (out.arabic < FLOOR_BODY) out.bad++;
      await p.close();
    }
  } finally {
    srv.close();
  }
  return out;
}

function printRun(out) {
  if (out.noThemes) { console.log('FAIL: the page has no THEMES map, so the five named themes do not exist to be measured'); return; }
  if (out.absent && out.absent.length) console.log('FAIL: the page has no theme named ' + out.absent.join(', '));
  if (typeof out.arabic === 'number') console.log('control: forest in Arabic, body text ' + out.arabic.toFixed(2) + ':1 (floor ' + FLOOR_BODY + ') ' + (out.arabic >= FLOOR_BODY ? 'ok' : 'FAIL'));
  console.log('theme        engine    probes');
  for (const row of out.rows) {
    const tag = row.isTheme ? 'THEME' : 'system';
    const head = row.style.padEnd(12) + ' ' + String(row.pal ? row.pal.sys : '-').padEnd(9) + ' ';
    const cells = row.cells.map((c) => {
      if (c.skip) return c.name + ' SKIP';
      if (c.why) return c.name + ' ' + c.why;
      return c.name + ' ' + c.ratio.toFixed(2) + '/' + c.floor.toFixed(1) + (c.pass ? '' : ' MISS');
    });
    console.log((row.ok ? 'ok   ' : 'FAIL ') + tag.padEnd(6) + ' ' + head + cells.join('  '));
    for (const c of row.cells) {
      if (c.why) console.log('       ' + c.name + ': ' + c.why);
      else if (c.pass === false) console.log('       ' + c.name + ' "' + c.text + '" ' + c.size + 'px/' + c.weight + ' reads ' + c.ratio.toFixed(2) + ':1, floor ' + c.floor.toFixed(1) + ':1 - ' + (row.isTheme ? 'this theme does not ship' : 'an older system, reported and not gated'));
    }
  }
  const tRows = out.rows.filter((r) => r.isTheme).length;
  const sRows = out.rows.length - tRows;
  console.log((out.bad ? 'FAILED' : 'PASS') + ': ' + tRows + ' named themes and ' + sRows + ' systems measured in Chrome at 390x844, ' + out.measured + ' ratios computed, ' + out.bad + ' named-theme ratio(s) below their floor, ' + out.skipped + ' probe(s) skipped out loud. Floors: ' + FLOOR_BODY + ':1 body and muted, ' + FLOOR_LARGE + ':1 for large text.');
  if (out.systemBelow) console.log('REPORTED, NOT GATED: ' + out.systemBelow + ' reading(s) in the five older systems are below their floor (named above). They are not part of this change, and this gate does not pretend they pass.');
}

(async () => {
  const src = fs.readFileSync(IDX, 'utf8');
  if (src.indexOf(MUTATE_FROM) < 0) notRun('the sunset muted colour this gate mutates (' + MUTATE_FROM + ') is not in the page, so the can-it-fail run cannot be set up');
  if (src.indexOf(MUTATE2_FROM) < 0) notRun('the accent-as-text rule this gate mutates (' + MUTATE2_FROM + ') is not in the page, so the accent proof cannot be set up');
  const mutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-theme-'));
  fs.cpSync(PUB, mutDir, { recursive: true });
  fs.writeFileSync(path.join(mutDir, 'index.html'), src.replace(MUTATE_FROM, MUTATE_TO));
  const mut2Dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-accent-'));
  fs.cpSync(PUB, mut2Dir, { recursive: true });
  fs.writeFileSync(path.join(mut2Dir, 'index.html'), src.replace(MUTATE2_FROM, MUTATE2_TO));

  const browser = await pup.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  let real, mutated;
  try {
    console.log('---- the gate, against the site as it ships');
    real = await runAgainst(browser, PUB, 'shipping');
    printRun(real);
    console.log('\n---- can this gate fail? the same run against sunset with its muted text darkened past the floor');
    mutated = await runAgainst(browser, mutDir, 'mutated');
    const mutSunset = mutated.rows.filter((r) => r.style === 'sunset' && !r.ok);
    const named = mutSunset.length > 0;
    console.log((named ? 'ok   ' : 'FAIL ') + 'the mutated run went red and named sunset (' + mutated.bad + ' named-theme ratio(s) below floor)');
    if (!named) {
      console.log('FAIL: a theme whose muted text is unreadable came back green, so a green from this gate would mean nothing');
      process.exitCode = 1;
    }
    console.log('\n---- can this gate fail on the accent? the same run with the price back on the raw accent');
    const mut2 = await runAgainst(browser, mut2Dir, 'accent-reverted');
    const accentNamed = mut2.rows.filter((r) => !r.ok && r.cells.some((c) => c.name === '.pc .pr' && c.pass === false));
    console.log((accentNamed.length ? 'ok   ' : 'FAIL ') + 'the accent-reverted run went red on the price in ' + accentNamed.map((r) => r.style).join(', ') + ' (' + mut2.bad + ' named-theme, ' + mut2.systemBelow + ' system reading(s) below floor)');
    if (!accentNamed.length) {
      console.log('FAIL: the price came back at the raw accent and nothing went red, so the accent fix is not being measured');
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
    fs.rmSync(mutDir, { recursive: true, force: true });
    fs.rmSync(mut2Dir, { recursive: true, force: true });
  }
  if (real.noThemes || (real.absent && real.absent.length) || real.bad) process.exitCode = 1;
})();
