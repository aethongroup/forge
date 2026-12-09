// Arabic used to be served from an inline block inside index.html, so the 347-key pack at i18n/ar.json was
// loaded and then ignored: t(k) built its lookup key from the Arabic literal while the pack is keyed by the
// English source, so every lookup missed and the inline literal won. This gate proves the pack is what the
// page actually reads: for every string key in UI.en, t(k) must come back non-empty and equal to the pack's
// value for that English source. A key that falls back to the inline literal is a failure, because it means
// the pack is missing a string the UI renders.
const puppeteer = require(process.env.PPT || '/tmp/forge/t/node_modules/puppeteer-core'), http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', 'public');
const mt = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.css': 'text/css', '.webp': 'image/webp', '.ico': 'image/x-icon' };
const srv = http.createServer((q, r) => { let u = q.url.split('?')[0]; if (u.startsWith('/api/')) { r.statusCode = 503; return r.end('{}'); }
  try { r.setHeader('content-type', mt[path.extname(u === '/' ? 'index.html' : u)] || 'text/plain'); r.end(fs.readFileSync(root + (u === '/' ? '/index.html' : u))); } catch (e) { r.statusCode = 404; r.end('no'); } });
const sleep = t => new Promise(r => setTimeout(r, t));
let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) bad++; };
const FLOOR = 100; // the UI carries at least this many string keys; below it the measurement is broken, not green

(async () => {
  await new Promise(r => srv.listen(0, r));
  const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const pg = await b.newPage(); await pg.setViewport({ width: 390, height: 844 });
  await pg.goto('http://localhost:' + srv.address().port + '/', { waitUntil: 'load' });
  await pg.evaluate(() => { try { localStorage.setItem('forge-tl', 'ar'); } catch (e) {} });
  await pg.reload({ waitUntil: 'load' }); await sleep(2200);

  const r = await pg.evaluate(() => {
    const d = window.TLD || {}, keys = Object.keys(UI.en);
    const strs = keys.filter(k => typeof UI.en[k] === 'string');
    const fromPack = [], fallback = [], empty = [];
    for (const k of strs) {
      const en = UI.en[k], got = t(k);
      if (typeof got !== 'string' || !got.trim()) { empty.push(k); continue; }
      if (typeof d[en] === 'string' && d[en].trim()) { if (got === d[en]) fromPack.push(k); else fallback.push(k + ' (pack value not returned)'); }
      else fallback.push(k);
    }
    return { lang: document.documentElement.lang, dir: document.documentElement.dir, packKeys: Object.keys(d).length,
      uiKeys: strs.length, fromPack: fromPack.length, fallback, empty };
  });

  console.log('ui string keys ' + r.uiKeys + ', pack keys ' + r.packKeys + ', resolved from the pack ' + r.fromPack);
  ok(r.lang === 'ar' && r.dir === 'rtl', 'the page is Arabic and rtl (lang=' + r.lang + ' dir=' + r.dir + ')');
  ok(r.packKeys >= FLOOR, 'the Arabic pack loaded with at least ' + FLOOR + ' keys (' + r.packKeys + ')');
  ok(r.uiKeys >= FLOOR, 'the UI carries at least ' + FLOOR + ' string keys (' + r.uiKeys + ')');
  ok(r.empty.length === 0, 'no UI key renders an empty string' + (r.empty.length ? ' (' + r.empty.slice(0, 5).join(', ') + ')' : ''));
  ok(r.fallback.length === 0, 'every UI string key comes from the pack, none falls back to the inline literal' + (r.fallback.length ? ' (' + r.fallback.length + ' fell back, e.g. ' + r.fallback.slice(0, 3).join(' | ') + ')' : ''));
  ok(r.fromPack === r.uiKeys, 'resolved ' + r.fromPack + ' of ' + r.uiKeys + ' string keys from i18n/ar.json');
  await b.close(); srv.close();
  console.log(bad ? 'ARABIC PACK GATE FAILED: ' + bad + ' check(s)' : 'arabic pack gate passed');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.log('NOT RUN: the page could not be measured: ' + e.message); process.exit(78); });
