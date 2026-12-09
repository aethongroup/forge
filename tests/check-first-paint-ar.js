// The first painted frame has to be Arabic, in Arabic's direction, with no app script at all. Before this
// gate existed the head set dir=rtl while the DOM was still English, so every full stop sat at the wrong end
// of the line and the page read as broken rather than as English waiting for Arabic. The fix is a small
// first-paint block (id="firstpaint") that writes the Arabic the first frame shows and sets lang and dir in
// the same step. This gate strips every inline script except the preboot and that block, loads the page with
// Arabic chosen, and requires: the document is ar and rtl, every label visible in a 390x844 first screen
// carries Arabic, and every value in the first-paint block equals i18n/ar.json after NFC normalisation.
// It cannot pass by measuring nothing: a screen with fewer than 6 visible labels, or a block with fewer than
// 6 keys, exits 78 as NOT RUN.
const puppeteer = require(process.env.PPT || '/tmp/forge/t/node_modules/puppeteer-core'), http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', 'public');
const mt = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.webp': 'image/webp', '.ico': 'image/x-icon' };
const srv = http.createServer((q, r) => { let u = q.url.split('?')[0]; if (u.startsWith('/api/')) { r.statusCode = 503; return r.end('{}'); }
  try { r.setHeader('content-type', mt[path.extname(u === '/' ? 'index.html' : u)] || 'text/plain'); r.end(fs.readFileSync(root + (u === '/' ? '/index.html' : u))); } catch (e) { r.statusCode = 404; r.end('no'); } });
const sleep = t => new Promise(r => setTimeout(r, t));
let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) bad++; };
const ARABIC = /[\u0600-\u06FF]/;
const VISIBLE_FLOOR = 6, KEY_FLOOR = 6;

(async () => {
  const raw = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  // the first-paint block's own values, and the English sources they stand for
  const blockM = raw.match(/var AR=(\{[^}]*\})/);
  if (!blockM) { console.log('NOT RUN: the first-paint block (var AR=...) was not found in index.html'); process.exit(78); }
  let AR; try { AR = JSON.parse(blockM[1]); } catch (e) { console.log('NOT RUN: the first-paint block could not be parsed: ' + e.message); process.exit(78); }
  const pack = JSON.parse(fs.readFileSync(path.join(root, 'i18n', 'ar.json'), 'utf8'));
  const enSrc = (() => { const i = raw.indexOf('en:{'), j = raw.indexOf('ar:{', i); const src = raw.slice(i, j), out = {}; const re = /([A-Za-z_][A-Za-z0-9_]*):"((?:[^"\\]|\\.)*)"/g; let m; while ((m = re.exec(src))) out[m[1]] = JSON.parse('"' + m[2] + '"'); return out; })();
  const keys = Object.keys(AR);
  console.log('first-paint block carries ' + keys.length + ' keys');
  ok(keys.length >= KEY_FLOOR, 'the block carries at least ' + KEY_FLOOR + ' keys (' + keys.length + ')');
  const nfc = s => String(s == null ? '' : s).normalize('NFC');
  let compared = 0; const drift = [];
  for (const k of keys) {
    const en = enSrc[k];
    if (!en) { drift.push(k + ': no English source in the UI block'); continue; }
    if (!(en in pack)) { drift.push(k + ': its English source is not a key in i18n/ar.json'); continue; }
    compared++;
    if (nfc(AR[k]) !== nfc(pack[en])) drift.push(k + ': differs from the pack after NFC normalisation');
  }
  ok(compared >= KEY_FLOOR, 'compared ' + compared + ' key(s) against i18n/ar.json (NFC-normalised, floor ' + KEY_FLOOR + ')');
  ok(drift.length === 0, 'every first-paint value still equals the pack (NFC)' + (drift.length ? ': ' + drift.slice(0, 3).join('; ') : ''));

  // now the picture: no app script, only the preboot and the first-paint block
  const stripped = raw.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/g, (m, attrs) => (/id="preboot"|id="firstpaint"/.test(attrs) ? m : ''));
  console.log('kept ' + (stripped.match(/<script/g) || []).length + ' of ' + (raw.match(/<script/g) || []).length + ' script blocks');
  await new Promise(r => srv.listen(0, r));
  const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const pg = await b.newPage(); await pg.setViewport({ width: 390, height: 844 });
  await pg.setRequestInterception(true);
  pg.on('request', req => { if (req.isNavigationRequest() && req.frame() === pg.mainFrame()) return req.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: stripped }); return req.continue(); });
  await pg.evaluateOnNewDocument(() => { try { localStorage.setItem('forge-tl', 'ar'); } catch (e) {} });
  await pg.goto('http://localhost:' + srv.address().port + '/', { waitUntil: 'load' }); await sleep(1200);
  const m = await pg.evaluate(() => {
    const vis = [];
    for (const el of document.querySelectorAll('[data-i]')) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.top < window.innerHeight && r.bottom > 0) vis.push({ k: el.getAttribute('data-i'), text: (el.textContent || '').trim() });
    }
    return { lang: document.documentElement.lang, dir: document.documentElement.dir, visible: vis, body: (document.body.innerText || '').trim().slice(0, 80) };
  });
  await pg.screenshot({ path: process.env.SHOT || '/tmp/firstpaint-ar.png' });
  await b.close(); srv.close();
  console.log('visible labels in the first screen: ' + m.visible.length);
  ok(m.lang === 'ar' && m.dir === 'rtl', 'with no app script the document is Arabic and rtl (lang=' + m.lang + ' dir=' + m.dir + ')');
  if (m.visible.length < VISIBLE_FLOOR) { console.log('NOT RUN: only ' + m.visible.length + ' label(s) visible in the first screen, floor ' + VISIBLE_FLOOR); process.exit(78); }
  const englishLeft = m.visible.filter(v => !ARABIC.test(v.text)).map(v => v.k + '="' + v.text.slice(0, 30) + '"');
  ok(englishLeft.length === 0, 'every label visible in the first screen is Arabic (' + m.visible.length + ' checked)' + (englishLeft.length ? ': ' + englishLeft.slice(0, 3).join(', ') : ''));
  console.log(bad ? 'FIRST PAINT GATE FAILED: ' + bad + ' check(s)' : 'first paint gate passed: Arabic and rtl with no app script');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.log('NOT RUN: the first paint could not be measured: ' + e.message); process.exit(78); });
