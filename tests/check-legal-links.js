/* Legal-links gate. Every product surface links its privacy policy and its terms. Forge shipped with
   privacy only, so this asserts both, on both surfaces that can show them (the page footer and the
   Settings sheet, which is the one a phone user actually reaches), and it fetches the two pages the
   links point at so a dead link fails the ship rather than the person. */
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'public');
const T = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const PRIVACY = 'https://datum-legal.pages.dev/forge/privacy';
const TERMS = 'https://datum-legal.pages.dev/forge/terms';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS' : 'FAIL') + ' ' + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  /* floor: the footer carries both links, in the markup, not only in the script that builds Settings */
  const footer = html.slice(html.indexOf('<footer'), html.indexOf('</footer>') + 9);
  ok(footer.indexOf(PRIVACY) >= 0, 'footer links the privacy policy');
  ok(footer.indexOf(TERMS) >= 0, 'footer links the terms');
  /* hosts: a disclosure that names the wrong address is a trust bug, so the rule is stated once here */
  const STALE = 'aethongroup.pages.dev';
  const HOST = 'datumhq.pages.dev';
  ok(html.indexOf(STALE) < 0, 'the page names no stale host (' + STALE + ')');
  ok(html.indexOf(HOST) >= 0, 'the page names the current company host (' + HOST + ')');
  const dictDir = path.join(ROOT, 'i18n');
  const dictsWithStale = fs.readdirSync(dictDir).filter(f => f.endsWith('.json') && fs.readFileSync(path.join(dictDir, f), 'utf8').indexOf(STALE) >= 0);
  ok(dictsWithStale.length === 0, 'no dictionary carries the stale host (checked ' + fs.readdirSync(dictDir).filter(f => f.endsWith('.json')).length + ' files, ' + dictsWithStale.length + ' bad)');

  /* the Settings sheet, where the phone user finds it */
  const nT = html.split(TERMS).length - 1, nP = html.split(PRIVACY).length - 1;
  ok(nT >= 2 && nP >= 2, 'both links exist on both surfaces (terms ' + nT + ', privacy ' + nP + ')');

  /* the two pages the links point at must actually answer, in both languages */
  for (const [name, url] of [['privacy', PRIVACY], ['terms', TERMS], ['terms ar', TERMS + '?lang=ar']]) {
    let st = 0, body = '';
    try { const r = await fetch(url, { redirect: 'follow' }); st = r.status; body = await r.text(); } catch (e) { st = 0; }
    ok(st === 200 && body.length > 2000, name + ' page answers (' + st + ', ' + body.length + ' bytes)');
  }

  /* the Arabic switch is client-side, so prove it in a browser rather than trusting the query string */
  const srv = http.createServer((q, r) => {
    const u = q.url.split('?')[0];
    if (u.startsWith('/api/')) { r.statusCode = 503; return r.end(); }
    try {
      const f = path.join(ROOT, u === '/' ? 'index.html' : u);
      r.setHeader('content-type', T[path.extname(f)] || 'text/plain');
      r.end(fs.readFileSync(f));
    } catch (e) { r.statusCode = 404; r.end(); }
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const pup = require(process.env.PPT || '/tmp/forge/t/node_modules/puppeteer-core');
  const b = await pup.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });

  /* Forge's own Settings sheet: both links present, both pointing where they should */
  const pg = await b.newPage();
  await pg.setViewport({ width: 390, height: 844 });
  await pg.goto('http://localhost:' + port + '/', { waitUntil: 'domcontentloaded' });
  await wait(2500);
  /* the sheet is where the phone user reaches it, so open it the way the person does */
  const opened = await pg.evaluate(() => {
    const b = document.getElementById('cxset');
    if (!b) return false;
    b.click();
    return document.getElementById('ovst').classList.contains('on');
  });
  await wait(400);
  const links = await pg.evaluate(() => {
    const open = document.getElementById('stg') || document.getElementById('ovst');
    return {
      fglegal: !!document.getElementById('fglegal'), fgterms: !!document.getElementById('fgterms'),
      termsHref: (document.getElementById('fgterms') || {}).href || '',
      termsText: (document.getElementById('fgterms') || {}).textContent || '',
      termsBox: (() => { const e = document.getElementById('fgterms'); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })(),
      privacyBox: (() => { const e = document.getElementById('fglegal'); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })(),
      hasSheet: !!open
    };
  });
  await pg.close();
  ok(opened, 'the Settings sheet opens from its own button');
  ok(links.fglegal && links.fgterms, 'Settings shows both legal links (privacy ' + links.fglegal + ', terms ' + links.fgterms + ')');
  ok(links.termsHref === TERMS, 'the terms link points at the terms page (' + (links.termsHref || 'none') + ')');
  ok(/Terms/.test(links.termsText) && /[\u0600-\u06ff]/.test(links.termsText), 'the label carries both languages (' + links.termsText.trim() + ')');
  ok(!!links.termsBox && links.termsBox[1] >= 40, 'the terms link is big enough to tap (' + JSON.stringify(links.termsBox) + ')');
  ok(!!links.privacyBox && links.privacyBox[1] >= 40, 'the privacy link is still there and tappable (' + JSON.stringify(links.privacyBox) + ')');

  /* the terms page in Arabic: the ?lang=ar switch must actually change what is rendered */
  const ar = await b.newPage();
  await ar.setViewport({ width: 390, height: 844 });
  await ar.goto(TERMS + '?lang=ar', { waitUntil: 'networkidle2' });
  await wait(800);
  const arView = await ar.evaluate(() => ({
    lang: document.documentElement.lang, dir: document.documentElement.dir,
    arabic: /[\u0600-\u06ff]/.test(document.body.innerText.slice(0, 2000)),
    h1: (document.querySelector('h1') || {}).textContent || ''
  }));
  await ar.close();
  ok(arView.dir === 'rtl' && arView.arabic, 'the terms page renders Arabic at ?lang=ar (lang ' + arView.lang + ', dir ' + arView.dir + ', h1 "' + arView.h1.slice(0, 40) + '")');
  const en = await b.newPage();
  await en.setViewport({ width: 390, height: 844 });
  await en.goto(TERMS, { waitUntil: 'networkidle2' });
  await wait(800);
  const enView = await en.evaluate(() => ({ dir: document.documentElement.dir, h1: (document.querySelector('h1') || {}).textContent || '' }));
  await en.close();
  ok(enView.dir === 'ltr', 'the terms page defaults to English (dir ' + enView.dir + ', h1 "' + enView.h1.slice(0, 40) + '")');

  await b.close(); srv.close();
  console.log(fails ? ('LEGAL LINKS GATE FAILED: ' + fails) : 'legal links gate passed');
  process.exit(fails ? 1 : 0);
})();
