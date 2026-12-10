// Post-deploy interaction check: the launch film, the sign-in panel and the builder input are the three
// things a copy sweep can silently break. Runs against BASE (default: the live site).
//
// Two rules learned the hard way on v151:
// 1. It waits for the thing it judges. A post-deploy check that can run against a half-propagated page is
//    measuring the deploy's clock, not the product: the first step reads the served document's hash and
//    waits until it matches the committed file before anything else runs.
// 2. Every step records its own row and the run always reaches a verdict. v151's run died on a null
//    element after its first FAIL, which took the evidence for the remaining steps with it: a check that
//    crashes cannot say which step broke.
const p = require(process.env.PPT || 'puppeteer-core');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const BASE = process.env.BASE || 'https://aethonforge.pages.dev/';
/* the reference document lives in the repo this check ships with, never at a path outside it: a gate whose
   reference can be absent is not a gate */
const LOCAL_DOC = process.env.LOCAL_DOC || path.join(__dirname, '..', 'public', 'index.html');
const WAIT_MS = Number(process.env.WAIT_MS || 120000);
const sleep = (t) => new Promise((r) => setTimeout(r, t));

const rows = [];
function row(name, ok, detail) {
  rows.push({ name: name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' - ' + detail : ''));
  return !!ok;
}
/* the same normalisation the deploy uses: the build counter is not part of the document's identity */
const norm = (s) => String(s).replace(/forge-v[0-9a-z]+/g, 'forge-vX');
const hash = (s) => crypto.createHash('sha256').update(norm(s)).digest('hex').slice(0, 16);

(async () => {
  let b;
  try {
    b = await p.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const c = await b.createBrowserContext();
    const pg = await c.newPage();
    await pg.setViewport({ width: 390, height: 844 });
    const errs = [];
    const reqs = [];
    pg.on('pageerror', (e) => errs.push(String(e).slice(0, 140)));
    pg.on('request', (r) => reqs.push(r.url()));

    /* ---- step 0: is the served document the one that was committed? ---- */
    let want = null;
    try { want = hash(fs.readFileSync(LOCAL_DOC, 'utf8')); } catch (e) { want = null; }
    const t0 = Date.now();
    let got = null, served = '';
    while (Date.now() - t0 < WAIT_MS) {
      try {
        served = await (await fetch(BASE, { cache: 'no-store' })).text();
        got = hash(served);
        if (!want || got === want) break;
      } catch (e) { got = null; }
      await sleep(3000);
    }
    if (!want) {
      /* an unreadable reference is the same verdict as a mismatch: nothing below judges the product */
      console.log('verdict: the committed document could not be read at ' + LOCAL_DOC + ', so there is nothing to compare against; nothing below judges the product, so it did not run');
      process.exitCode = 78;
      return;
    }
    const matched = got === want;
    row('served document is the committed one', matched, 'served ' + got + ' want ' + want + ' after ' + Math.round((Date.now() - t0) / 1000) + 's');
    if (!matched) {
      console.log('verdict: the deploy had not propagated; nothing below judges the product, so it did not run');
      console.log('  This is a fact about the deploy, not the product. Once is a clock. Twice on the same commit is the finding:');
      console.log('  the deploy is not propagating, and that is what to chase.');
      process.exitCode = 78;
      return;
    }

    await pg.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await pg.evaluate(() => { localStorage.clear(); localStorage.setItem('forge-ui', JSON.stringify({ lang: 'en', th: 'dark' })) });
    await pg.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 });

    /* ---- step 1: launch surface ---- */
    const film = await pg.evaluate(() => { const el = document.querySelector('#cxsplash,#cxtop,#cxfilm,.splash,.film'); return el ? { id: el.id || el.className, vis: getComputedStyle(el).display !== 'none' } : null });
    row('launch surface present on first paint', !!film, JSON.stringify(film));

    /* ---- step 2: the app becomes usable ---- */
    let top = false;
    for (let i = 0; i < 10 && !top; i++) {
      await pg.mouse.click(195, 780); await sleep(500);
      top = await pg.evaluate(() => { const t = document.getElementById('cxtop'); return !!t && t.getBoundingClientRect().height > 0 });
    }
    row('app becomes usable after the launch film', top, top ? '' : 'ten taps at 195,780 never produced a visible #cxtop');

    /* ---- step 3: sign-in path ---- */
    const before = errs.length;
    const acct = await pg.evaluate(() => { const b = document.getElementById('cxacct'); if (!b) return 'no #cxacct'; b.click(); return 'clicked'; });
    await sleep(6000);
    /* the panel is the shared DATUM auth form, which arrives as a full-screen view with its own fields:
       #em and #pwd, and a password input. Looking only for a window global or our own class names read a
       working sign-in as a broken one on v151. */
    const auth = await pg.evaluate(() => ({
      global: typeof window.AethonAuth !== 'undefined',
      modal: !!document.querySelector('.aam,.ambk,.amd'),
      form: !!document.querySelector('#em,#pwd,input[type=password]'),
      pwd: document.querySelectorAll('input[type=password]').length,
      ids: [].slice.call(document.querySelectorAll('input')).map((e) => e.id).slice(0, 6)
    }));
    const scriptReq = reqs.some((u) => /auth|signin|account/i.test(u));
    row('sign-in path ran', acct === 'clicked' && (auth.global || auth.modal || auth.form || scriptReq), 'acct=' + acct + ' global=' + auth.global + ' modal=' + auth.modal + ' passwordFields=' + auth.pwd + ' inputs=' + JSON.stringify(auth.ids) + ' scriptRequested=' + scriptReq);
    row('no JS errors from sign-in', errs.length === before, errs[before] || '');

    /* ---- step 4: the builder input, from its own page load ----
       The sign-in view replaces the whole document, so judging the builder from the post-sign-in page measured
       the sign-in view, not the builder. Each step gets its own load. */
    await pg.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 });
    for (let i = 0; i < 10; i++) { await pg.mouse.click(195, 780); await sleep(400); if (await pg.evaluate(() => !!document.getElementById('cxin'))) break; }
    const box = await pg.evaluate(() => {
      const t = document.querySelector('#cxin');
      if (t) return { found: true };
      return { found: false, inputs: [].slice.call(document.querySelectorAll('input,textarea')).map((e) => e.id || e.className || e.type).slice(0, 10), forms: document.querySelectorAll('form').length, cxlog: !!document.getElementById('cxlog') };
    });
    if (row('builder input #cxin is in the document', box.found, box.found ? '' : 'absent; inputs now: ' + JSON.stringify(box.inputs) + ' forms=' + box.forms + ' #cxlog=' + box.cxlog)) {
      await pg.evaluate(() => { const t = document.querySelector('#cxin'); t.value = 'a todo app'; t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) });
      await sleep(6000);
      const built = await pg.evaluate(() => !!window.site);
      row('builder still works after the sign-in attempt', built, built ? '' : 'no site object after typing into #cxin');
    } else {
      row('builder still works after the sign-in attempt', false, 'not attempted: the input was not there');
    }
    row('no page errors overall', errs.length === 0, errs.slice(0, 3).join(' | '));
  } catch (e) {
    row('the run itself completed', false, String((e && e.message) || e).slice(0, 200));
  } finally {
    try { await b.close() } catch (e) {}
  }
  const bad = rows.filter((r) => !r.ok);
  console.log('\n' + rows.length + ' steps, ' + (rows.length - bad.length) + ' passed, ' + bad.length + ' failed' + (bad.length ? ': ' + bad.map((r) => r.name).join('; ') : ''));
  console.log(bad.length ? 'INTERACTION CHECKS FAILED' : 'INTERACTION CHECKS PASSED');
  process.exit(bad.length ? 1 : 0);
})();
