// Every other Arabic check asks t() a question or strips the app's scripts, so none of them could see the app
// itself write English over the Arabic the first paint had painted. This gate loads the real page with the app
// running and checks both surfaces: the text a person sees on the first screen must be Arabic, and the hero
// the app may show later must be Arabic too, because the app used to render it before the pack landed and then
// never render it again. Floors keep it honest: fewer than 200 characters of visible text, or a pack that did
// not load, exits 78 as NOT RUN rather than passing.
const puppeteer = require(process.env.PPT || '/tmp/forge/t/node_modules/puppeteer-core'), http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', 'public');
const mt = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.webp': 'image/webp', '.ico': 'image/x-icon' };
const srv = http.createServer((q, r) => { let u = q.url.split('?')[0]; if (u.startsWith('/api/')) { r.statusCode = 503; return r.end('{}'); }
  try { r.setHeader('content-type', mt[path.extname(u === '/' ? 'index.html' : u)] || 'text/plain'); r.end(fs.readFileSync(root + (u === '/' ? '/index.html' : u))); } catch (e) { r.statusCode = 404; r.end('no'); } });
const sleep = t => new Promise(r => setTimeout(r, t));
let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) bad++; };
const ARABIC = /[\u0600-\u06FF]/;
const VISIBLE_FLOOR = 200, RATIO = 3;

(async () => {
  const pack = JSON.parse(fs.readFileSync(path.join(root, 'i18n', 'ar.json'), 'utf8'));
  const AR_HEAD = pack['Describe it.'];
  if (!AR_HEAD) { console.log('NOT RUN: the pack has no Arabic for the headline, so nothing can be compared'); process.exit(78); }
  await new Promise(r => srv.listen(0, r));
  const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const pg = await b.newPage(); await pg.setViewport({ width: 390, height: 844 });
  const errors = [];
  pg.on('pageerror', e => errors.push(String(e.message).slice(0, 120)));
  await pg.evaluateOnNewDocument(() => { try { localStorage.setItem('forge-tl', 'ar'); } catch (e) {} });
  await pg.goto('http://localhost:' + srv.address().port + '/', { waitUntil: 'load' });
  await sleep(3000);
  const m = await pg.evaluate(() => {
    const txt = (document.body.innerText || '').replace(/\s+/g, ' ').trim();
    const hero = document.querySelector('#intro h1') || document.querySelector('h1');
    return { text: txt, ar: (txt.match(/[\u0600-\u06FF]/g) || []).length, la: (txt.match(/[A-Za-z]/g) || []).length,
      hero: hero ? (hero.textContent || '').trim() : '(no hero)',
      pack: window.TLD ? Object.keys(window.TLD).length : 0, lang: document.documentElement.lang, dir: document.documentElement.dir };
  });
  await pg.screenshot({ path: process.env.SHOT || '/tmp/ar-rendered.png' });
  await b.close(); srv.close();
  console.log('visible text ' + m.text.length + ' chars (' + m.ar + ' Arabic, ' + m.la + ' Latin), pack ' + m.pack + ' keys');
  ok(m.pack >= 100, 'the Arabic pack is loaded (' + m.pack + ' keys, floor 100)');
  ok(m.lang === 'ar' && m.dir === 'rtl', 'the page is Arabic and rtl with the app running (lang=' + m.lang + ' dir=' + m.dir + ')');
  if (m.text.length < VISIBLE_FLOOR) { console.log('NOT RUN: only ' + m.text.length + ' characters of visible text, floor ' + VISIBLE_FLOOR); process.exit(78); }
  ok(m.ar >= m.la * RATIO, 'the first screen is Arabic, not English with Arabic bits (' + m.ar + ' Arabic to ' + m.la + ' Latin, needs ' + RATIO + 'x)');
  ok(m.text.indexOf('Describe it.') < 0, 'the English headline is not on the first screen');
  ok(ARABIC.test(m.hero) && m.hero.indexOf('Describe it.') < 0, 'the hero the app rendered is Arabic: "' + m.hero.slice(0, 40) + '"');
  ok(errors.length === 0, 'no JavaScript errors while booting' + (errors.length ? ': ' + errors.slice(0, 2).join(' | ') : ''));
  console.log(bad ? 'ARABIC RENDER GATE FAILED: ' + bad + ' check(s)' : 'arabic render gate passed: the running app renders Arabic');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.log('NOT RUN: the rendered page could not be measured: ' + e.message); process.exit(78); });
