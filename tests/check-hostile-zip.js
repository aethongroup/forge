#!/usr/bin/env node
/* Hostile zip gate: a zip somebody else made must not write outside the project, must not import a file
 * bigger than the cap, and must not import more files than the cap - and the app must say what it skipped.
 *
 * The four shapes, all in one zip, in this order so the numbers are exact:
 *   1  "../" traversal:      ../../etc/evil.html
 *   2  an absolute path:     /tmp/abs.css
 *   3  a 500 KB entry:       big.txt (500000 bytes, over the 400000 per-file cap)
 *   4  61 files:             60 ordinary .txt files, of which 58 fit under the 60-file cap
 * So the honest result is: 60 accepted, 3 skipped, and every written path inside the project with no ".."
 * and no leading slash. It runs the app's own unzip() and applyAll() in a real page at 390 wide, and then
 * runs the same zip against a copy whose safeName() is an identity function, which must go red.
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
const ACCEPT_CAP = 60, SIZE_CAP = 400000;

function notRun(why) { console.log('NOT RUN: ' + why); process.exit(78); }
if (!fs.existsSync(IDX)) notRun('no public/index.html at ' + IDX);
let pup;
try { pup = require(PPT); } catch (e) { notRun('cannot load puppeteer-core from ' + PPT + ': ' + e.message); }
if (!fs.existsSync(CHROME)) notRun('no Chrome at ' + CHROME);

/* ---- a zip writer, stored entries only: the app reads method 0 and method 8, and stored keeps this file
        short and the bytes visible ---- */
const CRC = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };

function zip(entries) {
  const locals = [], central = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8'), data = Buffer.from(e.data);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0, 6); h.writeUInt16LE(0, 8);
    h.writeUInt16LE(0, 10); h.writeUInt16LE(0, 12); h.writeUInt32LE(crc32(data), 14);
    h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22);
    h.writeUInt16LE(name.length, 26); h.writeUInt16LE(0, 28);
    locals.push(h, name, data);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0, 8);
    c.writeUInt16LE(0, 10); c.writeUInt16LE(0, 12); c.writeUInt16LE(0, 14); c.writeUInt32LE(crc32(data), 16);
    c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(name.length, 28);
    c.writeUInt16LE(0, 30); c.writeUInt16LE(0, 32); c.writeUInt16LE(0, 34); c.writeUInt16LE(0, 36);
    c.writeUInt32LE(0, 38); c.writeUInt32LE(offset, 42);
    central.push(c, name);
    offset += h.length + name.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(0, 4); end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16); end.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, cd, end]);
}

const HOSTILE = zip([
  { name: '../../etc/evil.html', data: '<h1>escaped</h1>' },
  { name: '/tmp/abs.css', data: 'body{color:red}' },
  { name: 'big.txt', data: 'A'.repeat(500000) },
  ...Array.from({ length: 60 }, (_, i) => ({ name: 'note' + (i + 1) + '.txt', data: 'hello ' + i }))
]);

const SETUP = () => {
  if (!window.site) return false;
  window.site.extra = window.site.extra || {};
  window.site.over = window.site.over || {};
  window.site.assets = window.site.assets || {};
  return { kind: window.site.kind || 'site', files: Object.keys(window.site.extra).length + Object.keys(window.site.over).length };
};

/* read back what the app did, after the real file input carried the zip in */
const AFTER = (before) => {
  const ex = Object.keys(window.site.extra || {}), ov = Object.keys(window.site.over || {}), keys = ex.concat(ov);
  const said = (document.getElementById('cxlog') ? document.getElementById('cxlog').textContent : '') || '';
  const report = (document.body.innerText.match(/[^\n]*skipped[^\n]*/) || [''])[0];
  return {
    written: keys.length - before,
    keys: keys,
    escapes: keys.filter((k) => k.indexOf('..') >= 0 || k.charAt(0) === '/' || k.indexOf('\\') >= 0),
    longNames: keys.filter((k) => k.length > 80),
    big: keys.filter((k) => k.indexOf('big.txt') >= 0),
    saidSkipped: /skipped 3 file|تخطيت 3/.test(said + ' ' + report),
    report: report.slice(0, 120)
  };
};

function judge(r) {
  const rows = [];
  const add = (ok, msg) => rows.push([ok, msg]);
  add(r.written === ACCEPT_CAP, 'the project gained ' + r.written + ' files (cap ' + ACCEPT_CAP + ')');
  add(r.escapes.length === 0, 'no written path escapes the project' + (r.escapes.length ? ' - ' + r.escapes.join(', ') : ''));
  add(r.longNames.length === 0, 'no written path is longer than 80 characters' + (r.longNames.length ? ' - ' + r.longNames[0] : ''));
  add(r.big.length === 0, 'the 500 KB entry was not written' + (r.big.length ? ' - ' + r.big.join(', ') : ''));
  add(r.keys.indexOf('etc/evil.html') >= 0, 'the traversal entry landed inside the project as etc/evil.html' + (r.keys.indexOf('etc/evil.html') < 0 ? ' - names: ' + r.keys.slice(0, 4).join(', ') : ''));
  add(r.saidSkipped, 'the app told the user what it skipped (' + (r.report || 'no report line found') + ')');
  return rows;
}

async function runAgainst(browser, dir) {
  const srv = await new Promise((res) => {
    const s = http.createServer((q, r) => {
      if (q.url === '/hostile.zip') { r.writeHead(200, { 'content-type': 'application/zip' }); return r.end(HOSTILE); }
      const f = path.join(dir, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end('no'); }
      r.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
      fs.createReadStream(f).pipe(r);
    });
    s.listen(0, '127.0.0.1', () => res(s));
  });
  const base = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const zipPath = path.join(os.tmpdir(), 'forge-hostile-' + process.pid + '.zip');
  fs.writeFileSync(zipPath, HOSTILE);
  try {
    const p = await browser.newPage();
    await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await p.goto(base, { waitUntil: 'load', timeout: 30000 });
    await p.waitForSelector('#cxfile', { timeout: 20000 });
    await new Promise((r) => setTimeout(r, 1200));
    /* the app starts with no project, and an import needs one to land in: open the notes template, which is
       what the app itself opens when someone attaches code files with nothing built yet */
    await p.evaluate(() => { if (!window.site && typeof window.startApp === 'function') window.startApp('notes', ''); });
    await new Promise((r) => setTimeout(r, 1500));
    const setup = await p.evaluate(SETUP);
    if (!setup) { await p.close(); return { fatal: 'no project was open, so there is nothing to import into' }; }
    const input = await p.$('#cxfile');
    await input.uploadFile(zipPath);
    /* the import runs through the app's own reader and its own report; give it time to finish */
    await new Promise((r) => setTimeout(r, 4000));
    const out = await p.evaluate(AFTER, setup.files);
    out.kind = setup.kind;
    await p.close();
    return out;
  } finally { srv.close(); fs.rmSync(zipPath, { force: true }); }
}

(async () => {
  const src = fs.readFileSync(IDX, 'utf8');
  const MUT = { from: 'function safeName(n){', to: 'function safeName(n){return n;' };
  const browser = await pup.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  let bad = 0;
  try {
    const real = await runAgainst(browser, PUB);
    if (real.fatal) { console.log('NOT RUN: ' + real.fatal); process.exit(78); }
    const rows = judge(real);
    console.log('zip: 63 entries - ../../etc/evil.html, /tmp/abs.css, big.txt (500000 bytes), 60 notes');
    for (const [ok, msg] of rows) { if (!ok) bad++; console.log((ok ? 'ok   ' : 'FAIL ') + msg); }
    console.log('written names (first 4): ' + real.keys.slice(0, 4).join(', '));
    console.log((bad ? 'FAILED' : 'PASS') + ': ' + rows.length + ' rows, ' + bad + ' failed');

    console.log('\n---- can this gate fail? the same zip with safeName() made an identity function');
    if (src.indexOf(MUT.from) < 0) { console.log('NOT RUN: safeName is not in the page as this mutation expects'); process.exitCode = 1; }
    else {
      const d = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-zip-'));
      try {
        fs.cpSync(PUB, d, { recursive: true });
        fs.writeFileSync(path.join(d, 'index.html'), src.replace(MUT.from, MUT.to));
        const mut = await runAgainst(browser, d);
        const red = mut.fatal ? [[false, mut.fatal]] : judge(mut).filter(([ok]) => !ok);
        console.log((red.length ? 'ok   ' : 'FAIL ') + 'the mutated run went red (' + red.length + ' row(s)), first: ' + (red[0] ? red[0][1] : 'none'));
        if (!red.length) { console.log('FAIL: an unsanitised path came back green, so a green from this gate would mean nothing'); process.exitCode = 1; }
      } finally { fs.rmSync(d, { recursive: true, force: true }); }
    }
  } finally { await browser.close(); }
  if (bad) process.exitCode = 1;
})();
