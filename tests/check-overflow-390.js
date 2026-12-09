// A layout that has quietly started scrolling sideways is invisible in a diff and easy to miss in a
// screenshot, because the overflow sits off the right edge of a phone. This gate loads the page at a
// 390px phone viewport in English and in Arabic and asserts the document is exactly as wide as the
// window, printing both numbers so a pass shows what it measured. It refuses to report success when it
// cannot measure: no page, no text, or a width of zero exits 78 as NOT RUN.
const puppeteer = require(process.env.PPT || '/tmp/forge/t/node_modules/puppeteer-core'), http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', 'public');
const mt = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.css': 'text/css', '.webp': 'image/webp', '.ico': 'image/x-icon' };
const srv = http.createServer((q, r) => { let u = q.url.split('?')[0]; if (u.startsWith('/api/')) { r.statusCode = 503; return r.end('{}'); }
  try { r.setHeader('content-type', mt[path.extname(u === '/' ? 'index.html' : u)] || 'text/plain'); r.end(fs.readFileSync(root + (u === '/' ? '/index.html' : u))); } catch (e) { r.statusCode = 404; r.end('no'); } });
const sleep = t => new Promise(r => setTimeout(r, t));
let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) bad++; };
const W = 390, H = 844;

(async () => {
  await new Promise(r => srv.listen(0, r));
  const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const base = 'http://localhost:' + srv.address().port + '/';
  for (const [lang, dirWant] of [['en', 'ltr'], ['ar', 'rtl']]) {
    const pg = await b.newPage(); await pg.setViewport({ width: W, height: H });
    await pg.goto(base, { waitUntil: 'load' });
    await pg.evaluate(l => { try { localStorage.setItem('forge-tl', l); } catch (e) {} }, lang);
    await pg.reload({ waitUntil: 'load' }); await sleep(2000);
    const m = await pg.evaluate(() => {
      const d = document.documentElement;
      const wide = [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > d.clientWidth + 1; })
        .slice(0, 3).map(e => (e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/)[0] : '')));
      return { lang: d.lang, dir: d.dir, sw: d.scrollWidth, cw: d.clientWidth, bw: document.body.scrollWidth,
        text: (document.body.innerText || '').trim().length, wide };
    });
    if (!m.cw || m.text < 200) { console.log('NOT RUN: the page did not render (' + lang + ', ' + m.cw + 'px wide, ' + m.text + ' chars of text)'); await pg.close(); await b.close(); srv.close(); process.exit(78); }
    console.log(lang + ': scrollWidth ' + m.sw + ', clientWidth ' + m.cw + ', body ' + m.bw + ', ' + m.text + ' chars of text');
    ok(m.lang === lang && m.dir === dirWant, lang + ': the page is ' + lang + ' and ' + dirWant + ' (lang=' + m.lang + ' dir=' + m.dir + ')');
    ok(m.sw <= m.cw, lang + ': the document is not wider than the phone (scrollWidth ' + m.sw + ' <= clientWidth ' + m.cw + ')');
    ok(m.bw <= m.cw, lang + ': the body is not wider than the phone (body ' + m.bw + ' <= clientWidth ' + m.cw + ')');
    if (m.wide.length) console.log('   elements past the right edge: ' + m.wide.join(', '));
    await pg.close();
  }
  await b.close(); srv.close();
  console.log(bad ? 'OVERFLOW GATE FAILED: ' + bad + ' check(s)' : 'overflow gate passed at ' + W + 'px in en and ar');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.log('NOT RUN: the page could not be measured: ' + e.message); process.exit(78); });
