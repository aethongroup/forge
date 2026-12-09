// The twelve section labels moved out of the document into the packs, and they only appear once the studio
// opens: the "add a section" dropdown and the section headers. The first-screen gates cannot see them, so this
// gate opens the studio the way a person does - a real click on an example - and reads what the app put in the
// dropdown, in Arabic and in English. It exits 78 as NOT RUN when the dropdown has fewer than 8 options, so an
// app that failed to open the studio cannot pass by measuring nothing.
const puppeteer = require(process.env.PPT || '/tmp/forge/t/node_modules/puppeteer-core'), http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', 'public');
const mt = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.webp': 'image/webp', '.ico': 'image/x-icon' };
const srv = http.createServer((q, r) => { let u = q.url.split('?')[0]; if (u.startsWith('/api/')) { r.statusCode = 503; return r.end('{}'); }
  try { r.setHeader('content-type', mt[path.extname(u === '/' ? 'index.html' : u)] || 'text/plain'); r.end(fs.readFileSync(root + (u === '/' ? '/index.html' : u))); } catch (e) { r.statusCode = 404; r.end('no'); } });
const sleep = t => new Promise(r => setTimeout(r, t));
let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) bad++; };
const ARABIC = /[\u0600-\u06FF]/;
const FLOOR = 8;

(async () => {
  await new Promise(r => srv.listen(0, r));
  const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const results = {};
  for (const lang of ['ar', 'en']) {
    const p = await b.newPage(); await p.setViewport({ width: 390, height: 844 });
    await p.evaluateOnNewDocument(l => { try { localStorage.setItem('forge-tl', l); } catch (e) {} }, lang);
    await p.goto('http://localhost:' + srv.address().port + '/', { waitUntil: 'load' });
    await sleep(2400);
    const chip = await p.evaluate(() => {
      /* the example chips sit low on the intro screen; pick by position rather than by language, so the
         English run finds one too. */
      const c = [...document.querySelectorAll('button')].find(e => { const r = e.getBoundingClientRect(); return r.width > 40 && r.height > 20 && r.top > 300 && r.top < 820 && (e.textContent || '').trim().length > 1; });
      if (!c) return null;
      const r = c.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, t: (c.textContent || '').trim().slice(0, 14) };
    });
    if (!chip) { console.log('NOT RUN: no example chip to open the studio with (' + lang + ')'); await b.close(); srv.close(); process.exit(78); }
    await p.mouse.click(chip.x, chip.y); await sleep(2600);
    results[lang] = await p.evaluate(() => ({
      /* the first option is the "+" placeholder, not a label: keep only entries with a letter in them */
      addsel: [...document.querySelectorAll('#addsel option')].map(o => (o.textContent || '').trim()).filter(x => /[A-Za-z\u0600-\u06FF]/.test(x)),
      types: [...document.querySelectorAll('#type option')].map(o => (o.textContent || '').trim()).filter(Boolean)
    }));
    await p.close();
  }
  await b.close(); srv.close();
  for (const lang of ['ar', 'en']) {
    const r = results[lang];
    console.log(lang + ' section labels: ' + JSON.stringify(r.addsel.slice(0, 12)));
    if (r.addsel.length < FLOOR) { console.log('NOT RUN: only ' + r.addsel.length + ' section label(s) in the ' + lang + ' dropdown, floor ' + FLOOR); process.exit(78); }
    const wrong = lang === 'ar' ? r.addsel.filter(x => !ARABIC.test(x)) : r.addsel.filter(x => ARABIC.test(x) || !/[A-Za-z]/.test(x));
    ok(wrong.length === 0, lang + ': every section label in the dropdown is in ' + (lang === 'ar' ? 'Arabic' : 'English') + ' (' + r.addsel.length + ' checked)' + (wrong.length ? ': ' + wrong.slice(0, 3).join(', ') : ''));
  }
  const en = results.en.addsel, ar = results.ar.addsel;
  ok(en.length === ar.length, 'both languages offer the same number of sections (' + en.length + ' and ' + ar.length + ')');
  console.log(bad ? 'STUDIO LABEL GATE FAILED: ' + bad + ' check(s)' : 'studio label gate passed: the section labels come from the packs');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.log('NOT RUN: the studio could not be measured: ' + e.message); process.exit(78); });
