#!/usr/bin/env node
/* Complete-site gate: "complete the site" adds the sections that kind of business is missing, and all four
 * new section types render with real content.
 *
 * v9's one genuinely useful idea was RECS: a bakery, a clinic and a gym do not need the same sections, so the
 * phrase adds the ones that kind of business is missing rather than the same five for everyone. This gate runs
 * in the product's own page, not in a fixture:
 *   1  the phrase reaches the op: "complete the site" and "كمّل الموقع" both parse to {op:"completeSite"}
 *   2  every business type has a recommendation list, and every entry is a section the builder can make
 *   3  for each of the 9 types x EN/AR, the op on a one-section page adds exactly the missing recommendations,
 *      says so, and the result renders that many sections with text in them; running it twice adds nothing
 *   4  team, map, order and video render: cards with names, an hours table with a Maps link, an order form
 *      whose button carries the WhatsApp target, and a YouTube link that becomes an embed
 * then it repeats the whole run against copies whose RECS is empty and whose team renderer returns nothing,
 * which must both go red - a green from a check that cannot fail would say nothing about a bakery's site.
 *
 * Exit 0 pass, 1 fail, 78 cannot run.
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
const TYPES = ['food', 'shop', 'gym', 'clinic', 'school', 'realestate', 'event', 'portfolio', 'business'];
const KNOWN = ['hero', 'features', 'about', 'gallery', 'steps', 'stats', 'pricing', 'testimonials', 'faq', 'cta', 'contact', 'links', 'team', 'map', 'order', 'video'];

const MUTATIONS = [
  { name: 'RECS emptied', from: 'var RECS={food:', to: 'var RECS={food:[]};var __unused={food:' },
  { name: 'team renderer returns nothing', from: 'case "team":return "<section', to: 'case "team":return "";case "teamOff":return "<section' }
];

function notRun(why) { console.log('NOT RUN: ' + why); process.exit(78); }
if (!fs.existsSync(IDX)) notRun('no public/index.html at ' + IDX);
let pup;
try { pup = require(PPT); } catch (e) { notRun('cannot load puppeteer-core from ' + PPT + ': ' + e.message); }
if (!fs.existsSync(CHROME)) notRun('no Chrome at ' + CHROME);

function serve(dir) {
  return new Promise((res) => {
    const s = http.createServer((q, r) => {
      const f = path.join(dir, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end('no'); }
      r.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
      fs.createReadStream(f).pipe(r);
    });
    s.listen(0, '127.0.0.1', () => res(s));
  });
}

/* the four new sections, with real content, built by the app's own blankSec */
const BUILD = () => {
  const hero = blankSec('hero', 0, null, 'en').sec;
  hero.d.title = 'Nour Bakery';
  const team = blankSec('team', 3, null, 'en').sec;
  const map = blankSec('map', 2, null, 'en').sec;
  map.d.text = '12 Nile Street, Cairo';
  const order = blankSec('order', 0, null, 'en').sec;
  const video = blankSec('video', 0, null, 'en').sec;
  video.d.link = 'https://youtu.be/dQw4w9WgXcQ';
  return window.pageHtml({
    name: 'Nour Bakery', lang: 'en', col: '#ff7a3d', style: 'light', font: 'sans', rad: 'md',
    contact: '01012345678', cc: '20', type: 'food', desc: 'A bakery', wab: true,
    pages: [{ title: 'Home', slug: 'index', secs: [hero, team, map, order, video] }]
  }, 0, false);
};

/* the op itself, once per business type and language, on a page that has only a hero */
const COMPLETE = (types) => {
  const out = [];
  types.forEach((ty) => {
    ['en', 'ar'].forEach((lang) => {
      const mk = () => {
        const hero = blankSec('hero', 0, null, lang).sec;
        window.site = {
          name: 'Nour', lang: lang, col: '#ff7a3d', style: 'light', font: 'sans', rad: 'md',
          contact: '01012345678', cc: '20', type: ty, desc: 'd', wab: true,
          pages: [{ title: 'Home', slug: 'index', secs: [hero] }]
        };
      };
      const row = { ty: ty, lang: lang };
      try {
        mk();
        const notes = [];
        applyOps([{ op: 'completeSite' }], lang === 'ar', notes, {});
        const after = window.site.pages[0].secs.map((x) => x.type);
        const rec = (window.RECS[ty] || []).slice();
        row.added = after.length - 1;
        row.rec = rec.length;
        row.recTypes = rec;
        row.missing = rec.filter((s) => after.indexOf(s) < 0);
        row.note = String(notes[0] || '');
        row.html = window.pageHtml(window.site, 0, false);
        /* second run must add nothing and say so */
        const notes2 = [];
        applyOps([{ op: 'completeSite' }], lang === 'ar', notes2, {});
        row.again = window.site.pages[0].secs.length - 1 - row.added;
        row.againNote = String(notes2[0] || '');
        row.galleryHint = notes.some((n) => /^(Add photo|أضف صورة)$/.test(String(n).trim()));
      } catch (e) { row.err = String(e && e.message || e); }
      out.push(row);
    });
  });
  return out;
};

/* what the reader actually sees: how many sections are on the page, and whether any of them is a shell */
const MEASURE = () => {
  const els = Array.prototype.slice.call(document.querySelectorAll('section, header'));
  return {
    rendered: els.length,
    empty: els.filter((e) => (e.innerText || '').replace(/\s+/g, ' ').trim().length < 2).length,
    emptyIds: els.filter((e) => (e.innerText || '').replace(/\s+/g, ' ').trim().length < 2).map((e) => e.id || e.tagName)
  };
};

const PROBE = () => {
  const q = (s) => document.querySelectorAll(s).length;
  const o = document.querySelector('.xo a[data-xo]');
  const f = document.querySelector('.xvd iframe');
  const mapsBtn = document.querySelector('.xm a[href*="google.com/maps"]');
  return {
    teamCards: q('.xt .xc'),
    teamHasName: !!document.querySelector('.xt .xc h3'),
    hoursRows: q('.xm .xr'),
    mapsHref: mapsBtn ? mapsBtn.getAttribute('href') : null,
    orderFields: q('.xo .xf input') + q('.xo .xf textarea'),
    orderTarget: o ? (o.getAttribute('data-t') || '') : null,
    videoSrc: f ? f.getAttribute('src') : null
  };
};

const META = (types, known) => {
  const recs = {}, unknown = [];
  types.forEach((t) => { recs[t] = (window.RECS && window.RECS[t]) ? window.RECS[t].length : 0; });
  Object.keys(window.RECS || {}).forEach((t) => (window.RECS[t] || []).forEach((sec) => {
    if (known.indexOf(sec) < 0) unknown.push(t + ':' + sec);
  }));
  return { recs: recs, unknown: unknown, parseEn: JSON.stringify(parseSeg('complete the site')), parseAr: JSON.stringify(parseSeg('كمّل الموقع')) };
};

async function runAgainst(browser, dir) {
  const srv = await serve(dir);
  const base = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  let out;
  try {
    const app = await browser.newPage();
    await app.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await app.goto(base, { waitUntil: 'load', timeout: 30000 });
    await app.waitForFunction('typeof window.pageHtml === "function" && typeof window.applyOps === "function" && typeof window.RECS === "object"', { timeout: 20000 });
    const meta = await app.evaluate(META, TYPES, KNOWN);
    const per = await app.evaluate(COMPLETE, TYPES);
    const html = await app.evaluate(BUILD);
    const p = await browser.newPage();
    await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await p.setContent(html, { waitUntil: 'domcontentloaded' });
    await new Promise((r) => setTimeout(r, 250));
    const dom = await p.evaluate(PROBE);
    for (const row of per) {
      if (row.err || !row.html) continue;
      await p.setContent(row.html, { waitUntil: 'domcontentloaded' });
      await new Promise((r) => setTimeout(r, 120));
      const m = await p.evaluate(MEASURE);
      row.sections = m.rendered;
      row.empty = m.empty;
      row.emptyIds = m.emptyIds;
      delete row.html;
    }
    out = Object.assign({}, dom, meta, { per: per });
    await p.close();
    await app.close();
  } finally {
    srv.close();
  }
  return out;
}

function judge(r) {
  const rows = [];
  const add = (ok, msg) => rows.push([ok, msg]);
  add(r.parseEn === '[{"op":"completeSite"}]', 'EN "complete the site" parses to the op (' + r.parseEn + ')');
  add(r.parseAr === '[{"op":"completeSite"}]', 'AR "كمّل الموقع" parses to the op (' + r.parseAr + ')');
  for (const t of TYPES) add(r.recs[t] >= 4, 'RECS has a list for ' + t + ' (' + r.recs[t] + ' sections)');
  add(r.unknown.length === 0, 'every recommended section is one the builder can make' + (r.unknown.length ? ' - unknown: ' + r.unknown.join(', ') : ''));
  for (const row of (r.per || [])) {
    const tag = row.ty + '/' + row.lang;
    if (row.err) { add(false, tag + ': the op threw - ' + row.err); continue; }
    add(row.added === row.rec, tag + ': added ' + row.added + ' of ' + row.rec + ' recommended sections');
    add(row.missing.length === 0, tag + ': nothing recommended is missing' + (row.missing.length ? ' - missing ' + row.missing.join(', ') : ''));
    add(/^(Done: |تم: )/.test(row.note) && row.note.length > 12, tag + ': it named what it added (' + row.note.slice(0, 60) + ')');
    const want = 1 + row.rec - (row.recTypes.indexOf('gallery') >= 0 ? 1 : 0);
    add(row.sections >= want, tag + ': the result renders ' + row.sections + ' sections (a hidden empty gallery aside, expected ' + want + ')');
    add(row.empty === 0, tag + ': no section is an empty shell' + (row.empty ? ' - empty ' + row.emptyIds.join(', ') : ''));
    if (row.recTypes.indexOf('gallery') >= 0) add(row.galleryHint, tag + ': the note says the gallery shows once there are photos');
    add(row.again === 0 && /^(Done\.|تم\.)$/.test(row.againNote.trim()), tag + ': a second run adds nothing and says so (' + row.againNote.slice(0, 40) + ')');
  }
  add(r.teamCards >= 3 && r.teamHasName, 'team renders ' + r.teamCards + ' cards with names');
  add(r.hoursRows >= 2, 'hours render ' + r.hoursRows + ' rows');
  add(/google\.com\/maps/.test(r.mapsHref || ''), 'the hours block links to Maps (' + (r.mapsHref || 'none') + ')');
  add(r.orderFields === 3, 'the order form has 3 fields (' + r.orderFields + ')');
  add(/^https:\/\/wa\.me\/20/.test(r.orderTarget || ''), 'the order button carries the WhatsApp target (' + (r.orderTarget || 'none') + ')');
  add(/youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/.test(r.videoSrc || ''), 'a YouTube link becomes an embed (' + (r.videoSrc || 'none') + ')');
  return rows;
}

(async () => {
  const src = fs.readFileSync(IDX, 'utf8');
  const dirs = [];
  try {
    const browser = await pup.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    let bad = 0;
    try {
      const real = await runAgainst(browser, PUB);
      const rows = judge(real);
      for (const [ok, msg] of rows) { if (!ok) bad++; console.log((ok ? 'ok   ' : 'FAIL ') + msg); }
      console.log((bad ? 'FAILED' : 'PASS') + ': ' + rows.length + ' rows, ' + bad + ' failed');
      let mutatedBad = 0;
      for (const m of MUTATIONS) {
        console.log('\n---- can this gate fail? ' + m.name);
        if (src.indexOf(m.from) < 0) { console.log('NOT RUN: the page no longer contains the text this mutation edits'); mutatedBad++; continue; }
        const d = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-mut-'));
        dirs.push(d);
        fs.cpSync(PUB, d, { recursive: true });
        fs.writeFileSync(path.join(d, 'index.html'), src.replace(m.from, m.to));
        let red = [];
        try { red = judge(await runAgainst(browser, d)).filter(([ok]) => !ok); }
        catch (e) { console.log('ok   the mutated page could not even run the check (' + String(e && e.message || e).slice(0, 120) + ')'); continue; }
        console.log((red.length ? 'ok   ' : 'FAIL ') + 'the mutated run went red (' + red.length + ' row(s)), first: ' + (red[0] ? red[0][1] : 'none'));
        if (!red.length) mutatedBad++;
      }
      if (mutatedBad) { console.log('FAIL: a mutation came back green, so a green from this gate would mean nothing'); process.exitCode = 1; }
    } finally { await browser.close(); }
    if (bad) process.exitCode = 1;
  } finally {
    dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true }));
  }
})();
