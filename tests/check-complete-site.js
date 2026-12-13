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
 *   5  the chat can edit what it added: a team member by number and by ordinal, in EN and AR, the map address
 *      and the order paragraph. A section you can add but never change is a dead end, so each phrasing must
 *      land in the data AND in the rendered page, and the Arabic team phrase must not be read as the site name.
 *   6  the page a person looks at: the capture is taken after scrolling the whole page, then every row of it
 *      is read back and a band longer than 300px with no ink in it fails. A full-page capture paints what has
 *      been on screen, so a capture without scrolling showed me a page that was complete and looked empty -
 *      which is why the capture scrolls first. The control puts a 900px empty section in the same page and the
 *      measurement has to find it, or a green above would only mean the check cannot see a hole at all.
 * then it repeats the whole run against copies whose RECS is empty, whose team renderer returns nothing, whose
 * order/address field writes the wrong key and whose team noun is gone, which must all go red - a green from a
 * check that cannot fail would say nothing about a bakery's site.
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
  { name: 'team renderer returns nothing', from: 'case "team":return "<section', to: 'case "team":return "";case "teamOff":return "<section' },
  { name: 'the address and order text write d.sub again', from: 'if(type==="about"||type==="contact"||type==="map"||type==="order"||type==="video")', to: 'if(type==="about"||type==="contact")' },
  { name: 'team is not an item noun', from: '|faq|team|members?|people|hours?|', to: '|faq|hours?|', all: true }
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

/* a whole generated site, the thing a customer ends up with: hero plus everything "complete the site" adds */
const TALL = () => {
  const hero = blankSec('hero', 0, null, 'en').sec;
  hero.d.title = 'Nour Bakery';
  window.site = {
    name: 'Nour Bakery', lang: 'en', col: '#ff7a3d', style: 'light', font: 'sans', rad: 'md',
    contact: '01012345678', cc: '20', type: 'food', desc: 'A bakery', wab: true,
    pages: [{ title: 'Home', slug: 'index', secs: [hero] }]
  };
  applyOps([{ op: 'completeSite' }], false, [], {});
  ['team', 'video'].forEach((t) => { if (!window.site.pages[0].secs.some((x) => x.type === t)) applyOps([{ op: 'addSection', section: t, count: 0, items: null, page: null }], false, [], {}); });
  ['change team member 1 to Sara Adel', 'set the address to 12 Nile Street, Cairo', 'set the order text to Write your order'].forEach((x) => { const o = parseSeg(x); if (o) applyOps(o, false, [], {}); });
  return window.pageHtml(window.site, 0, false);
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

/* the chat has to be able to edit what it added */
const EDIT = () => {
  const cases = [
    { say: 'change team member 1 to Sara Adel', want: 'Sara Adel', f: (s) => s.pages[0].secs[1].d.items[0][0] },
    { say: 'change the second team member role to Baker', want: 'Baker', f: (s) => s.pages[0].secs[1].d.items[1][1] },
    { say: 'غير اسم أول واحد في الفريق لسارة', want: 'سارة', f: (s) => s.pages[0].secs[1].d.items[0][0] },
    { say: 'set the address to 12 Nile Street, Cairo', want: '12 Nile Street, Cairo', f: (s) => s.pages[0].secs[2].d.text },
    { say: 'set the order text to Write your order', want: 'Write your order', f: (s) => s.pages[0].secs[3].d.text },
    { say: 'غير نص الطلب إلى اكتب طلبك', want: 'اكتب طلبك', f: (s) => s.pages[0].secs[3].d.text },
    { say: 'غير العنوان إلى 12 شارع النيل', want: '12 شارع النيل', f: (s) => s.pages[0].secs[2].d.text }
  ];
  return cases.map((c) => {
    const hero = blankSec('hero', 0, null, 'en').sec;
    window.site = {
      name: 'Nour', lang: 'en', col: '#ff7a3d', style: 'light', font: 'sans', rad: 'md',
      contact: '01012345678', cc: '20', type: 'food', desc: 'd', wab: true,
      pages: [{ title: 'Home', slug: 'index', secs: [hero, blankSec('team', 3, null, 'en').sec, blankSec('map', 2, null, 'en').sec, blankSec('order', 0, null, 'en').sec] }]
    };
    const o = parseSeg(c.say);
    let got = '', err = '';
    try { applyOps(o || [], false, [], {}); got = String(c.f(window.site) || ''); } catch (e) { err = String(e && e.message || e); }
    const html = window.pageHtml(window.site, 0, false);
    return { say: c.say, ops: JSON.stringify(o), got: got, want: c.want, rendered: html.indexOf(c.want) >= 0, name: window.site.name, err: err };
  });
};

/* Paint, not layout. A full-page screenshot of a tall page only contains what the browser has painted, and an
 * off-screen section is laid out but blank in the capture. So this scrolls the page first, then reads every row
 * of the resulting image back through a canvas and reports bands with no ink. */
async function painted(p, scroll, hole) {
  if (hole) await p.evaluate(() => {
    const sec = document.querySelectorAll('section')[1] || document.querySelector('section');
    sec.style.minHeight = '900px';
    Array.prototype.forEach.call(sec.children, (c) => { c.style.visibility = 'hidden'; });
  });
  const h = await p.evaluate(() => document.body.scrollHeight);
  /* Instant scrolls, not smooth ones. The generated page carries html{scroll-behavior:smooth}, so
     window.scrollTo(0, y) starts an animation: this loop retargeted it every 60ms and then photographed it in
     flight, which is a state no reader is ever in, and Chrome's capture path does not survive it. On the tree
     this gate was written against, the fourth viewport capture on one long-lived page never returned at all,
     while the page kept painting - rAF still ticking (339, then 700, then 760 a second later), performance.now
     still answering, the renderer idle at 11% CPU. That is what this gate's red actually meant for two days:
     a stalled capture, never a FORGE page that failed to paint. A paint check asks whether content is painted
     after a scroll, and the animation is irrelevant to that, so scroll instantly and never capture mid-flight. */
  if (scroll) {
    for (let y = 0; y < h; y += 500) { await p.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), y); await new Promise((r) => setTimeout(r, 60)); }
    await p.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await new Promise((r) => setTimeout(r, 250));
  }
  /* Slices, not one full-page capture. A tall page beats the decoder: "EncodingError: The source image cannot
     be decoded" is Chrome refusing a full-page bitmap it could not produce, and it killed this gate on any
     page long enough, on any tree. Each slice is a viewport-sized screenshot, decoded and reduced to "does this
     row carry ink" before the next scroll, so no image is ever bigger than the window. The per-row verdicts are
     stitched back into one column of rows in CSS pixels, which is all the hole logic below needs. */
  let dec = null;
  const vh = await p.evaluate(() => window.innerHeight);
  const dpr = await p.evaluate(() => window.devicePixelRatio || 1);
  const vp = p.viewport() || { width: 390, height: 844, deviceScaleFactor: 2 };
  const sliceHtml = await p.content();
  const blank = new Array(Math.ceil(h)).fill(true);
  for (let top = 0; top < h; top += vh) {
    /* One capture per page. Five viewport captures through one long-lived page and one CDP session is the thing
       that stalled: it never came back on the fourth, on this box, with the renderer still painting. Each slice
       now loads the same html into its own page, scrolls to its offset, captures once, reads the offset it
       actually got, and closes. The same measurement, one capture each. */
    const sp = await p.browser().newPage();
    await sp.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: vp.deviceScaleFactor || 1 });
    await sp.setContent(sliceHtml, { waitUntil: 'domcontentloaded' });
    await new Promise((r) => setTimeout(r, 120));
    await sp.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), top);
    await new Promise((r) => setTimeout(r, 120));
    const shot = await sp.screenshot();
    /* Decode in a blank page, not in the page under test: a generated site carries its own CSP, and a data:
       image in a document that forbids it fails decode() with exactly the EncodingError this gate died on. */
    if (!dec) { dec = await p.browser().newPage(); }
    const rows = await dec.evaluate(async (b64) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + b64;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const x = c.getContext('2d');
      x.drawImage(img, 0, 0);
      const d = x.getImageData(0, 0, img.width, img.height).data;
      const bgL = 0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2];
      const out = [];
      for (let row = 0; row < img.height; row++) {
        let ink = 0;
        for (let col = 0; col < img.width; col += 2) {
          const i = (row * img.width + col) * 4;
          const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          if (l < bgL - 18) { ink++; if (ink >= 4) break; }
        }
        out.push(ink < 4);
      }
      return out;
    }, Buffer.from(shot).toString('base64'));
    const realTop = await sp.evaluate(() => window.scrollY);
    await sp.close();
    for (let r = 0; r < rows.length; r++) {
      const y = Math.floor(realTop + r / dpr);
      if (y >= 0 && y < blank.length && !rows[r]) blank[y] = false;
    }
  }
  if (dec) { await dec.close(); dec = null; }
  await p.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  const runs = []; let st = null;
  for (let i = 0; i < blank.length; i++) {
    if (blank[i] && st === null) st = i;
    if (!blank[i] && st !== null) { runs.push([st, i - 1]); st = null; }
  }
  if (st !== null) runs.push([st, blank.length - 1]);
  const bands = runs.map(([a, b]) => ({ from: a, to: b, len: b - a + 1 }));
  const inner = bands.filter((b) => b.from > 20 && b.to < h - 20);
  return { height: Math.round(h), holes: inner.filter((b) => b.len > 300), longest: inner.slice().sort((a, b) => b.len - a.len)[0] || null };
}

/* the video link, which v9 got right and this did not: an id is eleven characters, and the share links
 * YouTube actually hands out put v= after other parameters */
const VID = () => {
  const cases = [
    ['https://youtu.be/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/watch?feature=share&v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://m.youtube.com/watch?app=desktop&v=dQw4w9WgXcQ&t=9', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/embed/dQw4w9WgXcQ?start=3', 'dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXc', ''],
    ['https://example.com/clip.mp4', '']
  ];
  return cases.map((c) => ({ u: c[0], want: c[1], got: (typeof window.vidId === 'function' ? window.vidId(c[0]) : 'NO HELPER') }));
};

/* the "no number yet" hint has to read as a problem on both grounds */
const HINT = () => {
  const mk = (mode) => {
    const hero = blankSec('hero', 0, null, 'en').sec;
    return window.pageHtml({ name: 'N', lang: 'en', col: '#ff7a3d', style: mode, font: 'sans', rad: 'md', contact: '', cc: '20', type: 'food', desc: 'd', wab: true, pages: [{ title: 'Home', slug: 'index', secs: [hero, blankSec('order', 0, null, 'en').sec] }] }, 0, false);
  };
  return { light: mk('light'), dark: mk('dark') };
};

/* The nav has to be opaque: a 60%-white bar over scrolling text shows a heading through itself, which reads
 * as a rendering fault in a still. And a section has to earn its place: an empty band is an empty screen. */
const BANDS = (mode, contact, text) => {
  const secs = [blankSec('hero', 0, null, 'en').sec, blankSec('contact', 0, null, 'en').sec];
  secs[1].d.contact = contact; secs[1].d.text = text || '';
  return window.pageHtml({ name: 'N', lang: 'en', col: '#ff7a3d', style: mode, font: 'sans', rad: 'md', contact: contact, cc: '20', type: 'food', desc: 'd', wab: true, pages: [{ title: 'Home', slug: 'index', secs: secs }] }, 0, false);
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

async function runAgainst(browser, dir, opts) {
  const paint = !opts || opts.paint !== false;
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
    const edit = await app.evaluate(EDIT);
    const vid = await app.evaluate(VID);
    const hint = await app.evaluate(HINT);
    /* the stylesheet can carry a red and the hint still render grey, so read the colour off the element itself */
    /* the hint is display:none until the order button is pressed with no number behind it, so press it and
       read the colour the reader would actually get - a stylesheet with the right hex is not the same thing */
    const hintColour = async (h) => {
      if (!h) return 'NO PAGE';
      /* a fresh page per case: setContent reuses the window, so the order script's once-only flag survives a
         rewrite and the second document never attaches its click handler */
      const hp = await browser.newPage();
      await hp.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
      try {
      await hp.setContent(h, { waitUntil: 'domcontentloaded' });
      await new Promise((r) => setTimeout(r, 150));
      return await hp.evaluate(async () => {
        const btn = document.querySelector('a[data-xo]');
        if (!btn) return 'NO ORDER BUTTON';
        if (btn.getAttribute('data-t')) return 'BUTTON HAD A TARGET';
        btn.click();
        await new Promise((r) => setTimeout(r, 100));
        const el = btn.closest('.xo').querySelector('.xe');
        if (!el) return 'NO .xe IN THE ORDER BLOCK';
        const cs = getComputedStyle(el);
        return cs.color + ' / ' + cs.display + ' / ' + (el.getClientRects().length ? 'on screen' : 'not painted');
      });
      } finally { await hp.close(); }
    };
    hint.lightOn = await hintColour(hint.light);
    hint.darkOn = await hintColour(hint.dark);
    /* read the nav off a real page, and the bands off a page whose contact section has nothing to say */
    const inspect = async (html, fn) => {
      const hp = await browser.newPage();
      await hp.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
      try { await hp.setContent(html, { waitUntil: 'domcontentloaded' }); await new Promise((r) => setTimeout(r, 120)); return await hp.evaluate(fn); }
      finally { await hp.close(); }
    };
    const NAVS = () => { const n = document.querySelector('nav'); if (!n) return 'NO NAV'; const c = getComputedStyle(n); return c.backgroundColor + ' / ' + c.position + ' / ' + c.borderBottomWidth; };
    const BANDINFO = () => [].map.call(document.querySelectorAll('.band'), (e) => ({ text: e.innerText.replace(/\s+/g, ' ').trim(), links: e.querySelectorAll('a').length }));
    hint.navLight = await inspect(await app.evaluate(BANDS, 'light', '01012345678', ''), NAVS);
    hint.navDark = await inspect(await app.evaluate(BANDS, 'dark', '01012345678', ''), NAVS);
    hint.bandsEmpty = await inspect(await app.evaluate(BANDS, 'light', '', ''), BANDINFO);
    hint.bandsFilled = await inspect(await app.evaluate(BANDS, 'light', '01012345678', ''), BANDINFO);
    const tallHtml = paint ? await app.evaluate(TALL) : null;
    /* two fresh pages: one is scrolled through before the capture, the other is never scrolled. The second is
       the control - it is the capture that lied to me, so it has to be the one that shows the hole. */
    const mkPage = async () => {
      if (!paint) return null;
      const q = await browser.newPage();
      await q.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
      await q.setContent(tallHtml, { waitUntil: 'domcontentloaded' });
      await new Promise((r) => setTimeout(r, 400));
      return q;
    };
    let paintedScrolled = null, paintedHole = null;
    if (paint) {
    const scrolledPage = await mkPage();
    paintedScrolled = await painted(scrolledPage, true);
    await scrolledPage.close();
    /* the control: the same page with one section stretched to 900px and its content hidden. The measurement has
       to see that hole, or a green on the page above would only mean the check cannot see anything. */
    const holePage = await mkPage();
    paintedHole = await painted(holePage, true, true);
    await holePage.close();
    }
    out = Object.assign({}, dom, meta, { per: per, edit: edit, vid: vid, hint: hint, painted: paintedScrolled, paintedHole: paintedHole });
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
  if (!r.painted) { rows.push([true, 'skipped: the paint rows are measured on the real page only; a mutation run does not repeat them']); }
  const holes = (r.painted && r.painted.holes) || [];
  if (r.painted) add(r.painted.height > 1000, 'the painted page is ' + (r.painted ? r.painted.height : '?') + 'px tall');
  if (r.painted) add(holes.length === 0, 'no band over 300px of the painted page is empty' + (holes.length ? ' - holes at ' + holes.map((h) => h.from + '..' + h.to + ' (' + h.len + 'px)').join(', ') : ''));
  const blind = (r.paintedBlind && r.paintedBlind.holes) || [];
  const control = (r.paintedHole && r.paintedHole.holes) || [];
  if (r.painted) add(control.length > 0, 'the same measurement sees a 900px hole when one is put there (' + control.length + ' band(s), first ' + (control[0] ? control[0].len + 'px at ' + control[0].from : 'none') + '; longest band on that page ' + (r.paintedHole && r.paintedHole.longest ? r.paintedHole.longest.len + 'px at ' + r.paintedHole.longest.from : 'none') + '), so a green above is not blindness');
  for (const v of (r.vid || [])) add(v.got === v.want, 'video id from ' + v.u + ' is ' + JSON.stringify(v.want) + ' (got ' + JSON.stringify(v.got) + ')');
  add(/#b42318/.test(r.hint && r.hint.light || ''), 'the missing-number hint carries a red on a light page (#b42318)');
  add(/#ff9b9b/.test(r.hint && r.hint.dark || ''), 'and a readable red on a dark page (#ff9b9b)');
  add(r.hint && r.hint.lightOn === 'rgb(180, 35, 24) / block / on screen', 'pressing order with no number shows the hint in rgb(180, 35, 24) on a light page (got ' + (r.hint && r.hint.lightOn) + ')');
  add(r.hint && r.hint.darkOn === 'rgb(255, 155, 155) / block / on screen', 'and in rgb(255, 155, 155) on a dark page (got ' + (r.hint && r.hint.darkOn) + ')');
  add(r.hint && r.hint.navLight === 'rgb(255, 255, 255) / sticky / 1px', 'the nav is opaque paper white with a hairline rule on a light page (got ' + (r.hint && r.hint.navLight) + ')');
  add(r.hint && r.hint.navDark === 'rgb(7, 8, 13) / sticky / 1px', 'and opaque on a dark page (got ' + (r.hint && r.hint.navDark) + ')');
  const be = (r.hint && r.hint.bandsEmpty) || [], bf = (r.hint && r.hint.bandsFilled) || [];
  add(be.length === 0, 'a contact section with no number and no text renders no band at all (got ' + JSON.stringify(be).slice(0, 120) + ')');
  add(bf.length === 1 && /01012345678/.test(bf[0].text) && bf[0].links >= 1, 'and the same section with a number renders one band carrying it and a link (got ' + JSON.stringify(bf).slice(0, 140) + ')');
  for (const e of (r.edit || [])) {
    const tag = '"' + e.say + '"';
    if (e.err) { add(false, tag + ': threw - ' + e.err); continue; }
    add(e.ops && e.ops !== '[]' && e.ops !== 'null', tag + ': the chat understood it (' + e.ops + ')');
    add(e.got === e.want, tag + ': the data now holds "' + e.want + '" (got "' + e.got + '")');
    add(e.rendered, tag + ': the page shows it');
    add(e.name === 'Nour', tag + ': it did not touch the site name (still ' + e.name + ')');
  }
  return rows;
}

(async () => {
  const src = fs.readFileSync(IDX, 'utf8');
  const dirs = [];
  try {
    /* protocolTimeout raised: the sliced capture runs one pixel loop per slice, and the 180s default measured
     that as 'Runtime.callFunctionOn timed out' - a transport timeout, not a verdict. */
    const browser = await pup.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 600000, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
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
        const from = m.from, to = m.to;
        const d = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-mut-'));
        dirs.push(d);
        fs.cpSync(PUB, d, { recursive: true });
        fs.writeFileSync(path.join(d, 'index.html'), m.all ? src.split(from).join(to) : src.replace(from, to));
        let red = [];
        try { red = judge(await runAgainst(browser, d, { paint: false })).filter(([ok]) => !ok); }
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
