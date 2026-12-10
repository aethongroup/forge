#!/usr/bin/env node
/* A site built with no AI, and a raw import.
 *
 * 1. blankSec() supplies the placeholder sections for a site the model never touched. Every section
 *    title it writes must be text: it used to be the whole language map, so a site built with no AI
 *    rendered "[object Object]" as its hero and as every section heading. This builds one site per
 *    language from every section type and fails on any heading that is empty or matches an object.
 * 2. A raw import is the user's own HTML. Our stylesheet must not reach it: if it does, the fix is to
 *    stop it reaching, not to correct the user's CSS from outside. This measures which it is.
 *
 * Exit 0 pass, 1 fail, 78 cannot run.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');

const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'public');
function notRun(why) { console.log('NOT RUN: ' + why); process.exit(78); }
function fail(why) { console.log('FAIL: ' + why); process.exitCode = 1; }
if (!fs.existsSync(path.join(PUB, 'index.html'))) notRun('no public/index.html');

const PPT = process.env.PPT;
if (!PPT) notRun('PPT is not set (path to puppeteer-core)');
let puppeteer;
try { puppeteer = require(PPT); } catch (e) { notRun('cannot load puppeteer-core from PPT: ' + e.message); }
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
if (!fs.existsSync(CHROME)) notRun('no Chrome at ' + CHROME);

const TYPES = ['hero', 'features', 'steps', 'faq', 'testimonials', 'pricing', 'about', 'contact', 'gallery', 'cta', 'links', 'stats'];

function serve(dir) {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' };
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

(async () => {
  const srv = await serve(PUB);
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const app = await browser.newPage();
    await app.setViewport({ width: 390, height: 844 });
    await app.goto('http://127.0.0.1:' + srv.address().port + '/index.html', { waitUntil: 'load', timeout: 30000 });
    await app.waitForFunction('typeof window.pageHtml === "function" && typeof window.blankSec === "function"', { timeout: 20000 });

    /* 1. no-AI site: every section type, both languages, headings read out of the rendered document */
    const rows = await app.evaluate((TYPES) => {
      const out = [];
      window.site = window.site || { contact: '' };  /* blankSec reads the global site for the contact section */
      ['en', 'ar'].forEach((L) => {
        const secs = TYPES.map((t) => blankSec(t, 0, null, L).sec);
        const s = { name: 'Test', lang: L, col: '#a3e635', style: 'dark', font: 'sans', rad: 'md', contact: '', type: 'bakery', desc: 'd', pages: [{ title: 'Home', slug: 'index', secs: secs }] };
        const doc = new DOMParser().parseFromString(pageHtml(s, 0, false), 'text/html');
        doc.querySelectorAll('h1,h2,h3').forEach((h) => {
          const t = (h.textContent || '').trim();
          out.push({ lang: L, tag: h.tagName.toLowerCase(), txt: t.slice(0, 40), bad: !t || /\[object Object\]/.test(t) || t === 'undefined' || t === 'null' });
        });
      });
      return out;
    }, TYPES);

    for (const L of ['en', 'ar']) {
      const mine = rows.filter((r) => r.lang === L);
      const bad = mine.filter((r) => r.bad);
      const ok = mine.length >= 8 && bad.length === 0;
      if (!ok) fail(L + ': ' + mine.length + ' headings rendered, ' + bad.length + ' bad' + (bad.length ? ' -> ' + bad.slice(0, 4).map((b) => b.tag + ' "' + b.txt + '"').join(' | ') : ''));
      console.log((ok ? 'ok   ' : 'FAIL ') + 'no-AI site, ' + L + ': ' + mine.length + ' headings from ' + TYPES.length + ' section types, 0 empty, 0 objects');
    }
    console.log('     sample: ' + rows.slice(0, 5).map((r) => r.tag + ' "' + r.txt + '"').join(' | '));

    /* 2. raw import: does Forge's stylesheet reach the user's own document? */
    const raw = await app.evaluate(() => {
      const userCss = 'h1{letter-spacing:5px;color:rgb(1, 2, 3)}';
      const s = { name: 'Raw', lang: 'en', raw: { 'index.html': '<!doctype html><html><head><style>' + userCss + '</style></head><body><h1>مرحبا</h1><p>hi</p></body></html>' } };
      const html = window.appInline ? window.appInline(s) : (window.rawInline ? window.rawInline(s, 'index.html') : null);
      return { html: html, hasThemeVar: /--acc|--bg|--mono/.test(html || ''), hasForgeFit: /forgefit/.test(html || '') };
    });
    if (!raw.html) notRun('neither appInline nor rawInline is reachable, so the raw-import question cannot be measured here');
    const themeReaches = raw.hasThemeVar || raw.hasForgeFit;
    console.log((themeReaches ? 'FAIL ' : 'ok   ') + 'raw import: Forge theme CSS in the user document = ' + themeReaches + ' (theme vars ' + raw.hasThemeVar + ', shell rules ' + raw.hasForgeFit + '), ' + raw.html.length + ' bytes out');
    if (themeReaches) fail('our stylesheet reaches a raw import, which is the bug to fix at the source');

    /* and the user's own rule still wins in a real render */
    const p = await browser.newPage();
    await p.setViewport({ width: 390, height: 844 });
    await p.setContent(raw.html, { waitUntil: 'load' });
    await new Promise((r) => setTimeout(r, 200));
    const ls = await p.evaluate(() => getComputedStyle(document.querySelector('h1')).letterSpacing);
    const ok = ls === '5px';
    if (!ok) fail('the user\'s own h1 tracking did not survive: ' + ls);
    console.log((ok ? 'ok   ' : 'FAIL ') + 'raw import render: the user\'s h1 keeps its own letter-spacing ' + ls + ' with Arabic text in it (no override)');
    await p.close();
  } finally {
    await browser.close();
    srv.close();
  }
  console.log('\n' + (process.exitCode ? 'FAILED' : 'PASS') + ': no-AI headings in both languages, and the raw-import boundary.');
})().catch((e) => { console.log('FAIL: ' + (e && e.message || e)); process.exitCode = 1; });
