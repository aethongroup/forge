/* Language detection gate. The rules: the person's own choice wins; otherwise the browser's language is
   used when we have it; otherwise English. Every language comes from the app's own dictionaries, and the
   browser is told not to offer a translation of its own. */
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'public');
const T = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS' : 'FAIL') + ' ' + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
ok(/<meta name="google" content="notranslate">/.test(html), 'the page tells the browser not to offer a translation');
ok(html.indexOf('translate_a/element.js') < 0 && html.indexOf('goog-te-combo') < 0 && html.indexOf('gtApply') < 0, 'no Google Translate script, combo or applier anywhere');

const srv = http.createServer((q, r) => {
  const u = q.url.split('?')[0];
  if (u.startsWith('/api/')) { r.statusCode = 503; return r.end('{}'); }
  try {
    const f = path.join(ROOT, u === '/' ? 'index.html' : u);
    r.setHeader('content-type', T[path.extname(f)] || 'text/plain');
    r.end(fs.readFileSync(f));
  } catch (e) { r.statusCode = 404; r.end(); }
});

(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const pup = require(process.env.PPT || '/tmp/forge/t/node_modules/puppeteer-core');
  const b = await pup.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });

  async function run(langs, saved) {
    const pg = await b.newPage();
    await pg.setViewport({ width: 390, height: 844 });
    await pg.evaluateOnNewDocument((L, S) => {
      try {
        Object.defineProperty(navigator, 'languages', { get: () => L, configurable: true });
        Object.defineProperty(navigator, 'language', { get: () => L[0], configurable: true });
      } catch (e) {}
      try { localStorage.clear(); if (S) localStorage.setItem('forge-ui', JSON.stringify(S)); } catch (e) {}
    }, langs, saved);
    await pg.goto('http://localhost:' + port + '/', { waitUntil: 'domcontentloaded' });
    await wait(2600);
    const r = await pg.evaluate(() => ({
      lang: document.documentElement.lang, dir: document.documentElement.dir,
      tl: (() => { try { return localStorage.getItem('forge-tl') || ''; } catch (e) { return ''; } })(),
      lang0: window.__lang0 || '',
      dict: !!window.TLD,
      sample: (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 160)
    }));
    await pg.close();
    return r;
  }

  /* 1. nothing saved, Arabic browser: Arabic, right to left, from the app's own strings */
  const ar = await run(['ar-EG', 'ar'], null);
  ok(ar.lang === 'ar' && ar.dir === 'rtl', 'ar-EG browser, no choice: lang=' + ar.lang + ' dir=' + ar.dir);
  ok(/[\u0600-\u06FF]/.test(ar.sample), 'ar-EG browser: the interface is in Arabic (' + ar.sample.slice(0, 60) + ')');

  /* 2. nothing saved, French browser: French from the dictionary, left to right */
  const fr = await run(['fr-FR', 'fr'], null);
  ok(fr.lang === 'fr' && fr.dir === 'ltr', 'fr-FR browser, no choice: lang=' + fr.lang + ' dir=' + fr.dir);
  ok(fr.dict === true, 'fr-FR browser: the French dictionary was loaded (dict=' + fr.dict + ')');
  ok(!/\bTell Forge what to build\b/.test(fr.sample), 'fr-FR browser: the English placeholder is gone (' + fr.sample.slice(0, 60) + ')');

  /* 3. nothing saved, a language we do not have: English */
  const xx = await run(['xx-YY'], null);
  ok(xx.lang === 'en' && xx.dir === 'ltr', 'unsupported browser language falls back to English (lang=' + xx.lang + ')');

  /* 4. a saved choice beats the browser */
  const savedEn = await run(['ar-EG'], { lang: 'en', th: 'dark' });
  ok(savedEn.lang === 'en' && savedEn.dir === 'ltr', 'a saved English choice beats an Arabic browser (lang=' + savedEn.lang + ')');
  const savedAr = await run(['fr-FR'], { lang: 'ar', th: 'dark' });
  ok(savedAr.lang === 'ar' && savedAr.dir === 'rtl', 'a saved Arabic choice beats a French browser (lang=' + savedAr.lang + ')');

  await b.close(); srv.close();
  console.log(fails ? ('LANGUAGE DETECTION GATE FAILED: ' + fails) : 'language detection gate passed');
  process.exit(fails ? 1 : 0);
})();
