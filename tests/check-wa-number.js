#!/usr/bin/env node
/* WhatsApp number gate: the number a visitor taps has a country code, or the tap goes nowhere.
 *
 * wa.me refuses a national number. The owner types what people type in Egypt - 01012345678 - and the
 * first version of the floating button and the contact button both sent those digits raw, so every tap
 * opened WhatsApp on a number that does not exist. One rule now normalises all the shapes people write,
 * and this gate reads the href out of a page Chrome actually rendered, for each shape.
 *
 * Cases, all against the product's own pageHtml() builder at 390x844:
 *   01012345678      -> https://wa.me/201012345678   (leading 0 dropped, +20 in front)
 *   +20 101 234 5678 -> https://wa.me/201012345678
 *   1012345678       -> https://wa.me/201012345678
 *   00201012345678   -> https://wa.me/201012345678   (00 prefix removed)
 *   447700900123     -> https://wa.me/447700900123   (already carries a country code, left alone)
 *   (empty)          -> no floating button at all
 * plus: the contact button in the hero resolves to the same number, the button is fully inside the
 * viewport at 320 and 390 with the page not scrolling sideways, and the button is a link with no script.
 *
 * The gate is then run again against a copy of the page whose waNum returns the raw digits, which is
 * exactly what shipped before this fix. That run must go red on the first case, or a green here would
 * mean nothing.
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

const CASES = [
  ['01012345678', 'https://wa.me/201012345678'],
  ['+20 101 234 5678', 'https://wa.me/201012345678'],
  ['1012345678', 'https://wa.me/201012345678'],
  ['00201012345678', 'https://wa.me/201012345678'],
  ['447700900123', 'https://wa.me/447700900123'],
  ['', '']
];
/* the same function with its rule removed: what shipped before this fix */
const MUTATE_FROM = 'var d=String(c||"").replace(/\\D/g,"");if(!d)return "";';
const MUTATE_TO = 'var d=String(c||"").replace(/\\D/g,"");if(!d)return "";return d;';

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

const BUILD = (contact) => {
  const hero = blankSec('hero', 0, null, 'en').sec;
  hero.d.title = 'Nour Bakery';
  /* a hero button with no link of its own takes the contact: that is the path a visitor taps */
  hero.d.cta = 'Order now';
  hero.d.link = '';
  const s = {
    name: 'Nour Bakery', lang: 'en', col: '#ff7a3d', style: 'light', font: 'sans', rad: 'md',
    contact: contact, type: 'bakery', desc: 'A bakery', wab: true,
    pages: [{ title: 'Home', slug: 'index', secs: [hero] }]
  };
  return window.pageHtml(s, 0, false);
};

const READ = () => {
  const a = document.querySelector('.fwa');
  const cta = document.querySelector('.hero .btn');
  return {
    fwa: a ? a.getAttribute('href') : null,
    fwaTag: a ? a.tagName : null,
    fwaOnclick: a ? (a.getAttribute('onclick') || '') : '',
    scripts: document.querySelectorAll('script[src]').length,
    cta: cta ? cta.getAttribute('href') : null,
    rect: a ? (() => { const r = a.getBoundingClientRect(); return { x: Math.round(r.x), right: Math.round(r.right), y: Math.round(r.y), bottom: Math.round(r.bottom), w: innerWidth, h: innerHeight }; })() : null,
    scrollW: document.documentElement.scrollWidth
  };
};

async function runAgainst(browser, dir) {
  const srv = await serve(dir);
  const base = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const rows = [];
  let bad = 0;
  try {
    const app = await browser.newPage();
    await app.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await app.goto(base, { waitUntil: 'load', timeout: 30000 });
    await app.waitForFunction('typeof window.pageHtml === "function" && typeof window.blankSec === "function"', { timeout: 20000 });
    for (const [contact, want] of CASES) {
      const html = await app.evaluate(BUILD, contact);
      for (const w of [390, 320]) {
        const p = await browser.newPage();
        await p.setViewport({ width: w, height: 844, deviceScaleFactor: 2 });
        await p.setContent(html, { waitUntil: 'load' });
        await new Promise((r) => setTimeout(r, 150));
        const m = await p.evaluate(READ);
        const tag = (contact || '(no contact)') + ' @' + w;
        if (want === '') {
          if (m.fwa !== null) { bad++; rows.push([false, tag + ': no floating button should exist, found ' + m.fwa]); }
          else rows.push([true, tag + ': no floating button, as it should be']);
        } else {
          if (m.fwa !== want) { bad++; rows.push([false, tag + ': the button points at ' + m.fwa + ', expected ' + want]); }
          else rows.push([true, tag + ': ' + m.fwa]);
          if (m.cta !== want) { bad++; rows.push([false, tag + ': the hero contact button points at ' + m.cta + ', expected ' + want]); }
          else rows.push([true, tag + ': hero contact button ' + m.cta]);
          if (m.fwaTag !== 'A') { bad++; rows.push([false, tag + ': the button is a <' + m.fwaTag + '>, not a link']); }
          if (m.fwaOnclick) { bad++; rows.push([false, tag + ': the button carries a script handler (' + m.fwaOnclick + ')']); }
          const r = m.rect;
          const outside = !r || r.x < -0.5 || r.right > r.w + 0.5 || r.bottom > r.h + 0.5 || r.y < -0.5;
          if (outside) { bad++; rows.push([false, tag + ': the button is not fully on screen ' + JSON.stringify(r)]); }
          else rows.push([true, tag + ': the button sits inside ' + r.w + 'x' + r.h + ' at ' + r.x + '..' + r.right]);
          if (m.scrollW > r.w + 1) { bad++; rows.push([false, tag + ': the page scrolls sideways (' + m.scrollW + ' vs ' + r.w + ')']); }
          else rows.push([true, tag + ': no sideways scroll (' + m.scrollW + ' vs ' + r.w + ')']);
        }
        await p.close();
      }
    }
  } finally {
    srv.close();
  }
  return { rows, bad };
}

(async () => {
  const src = fs.readFileSync(IDX, 'utf8');
  if (src.indexOf(MUTATE_FROM) < 0) notRun('the waNum rule this gate mutates is not in the page, so the can-it-fail run cannot be set up');
  const mutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-wa-'));
  fs.cpSync(PUB, mutDir, { recursive: true });
  fs.writeFileSync(path.join(mutDir, 'index.html'), src.replace(MUTATE_FROM, MUTATE_TO));

  const browser = await pup.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  let real, mut;
  try {
    real = await runAgainst(browser, PUB);
    for (const [ok, line] of real.rows) console.log((ok ? 'ok   ' : 'FAIL ') + line);
    console.log((real.bad ? 'FAILED' : 'PASS') + ': ' + real.rows.length + ' rows, ' + real.bad + ' failed');
    console.log('\n---- can this gate fail? the same run with waNum returning the raw digits');
    mut = await runAgainst(browser, mutDir);
    const red = mut.rows.filter(([ok]) => !ok);
    console.log((red.length ? 'ok   ' : 'FAIL ') + 'the raw-digit run went red (' + red.length + ' failing row(s)), first: ' + (red[0] ? red[0][1] : 'none'));
    if (!red.length) { console.log('FAIL: the old raw-digit behaviour came back green, so a green from this gate would mean nothing'); process.exitCode = 1; }
  } finally {
    await browser.close();
    fs.rmSync(mutDir, { recursive: true, force: true });
  }
  if (real.bad) process.exitCode = 1;
})();
