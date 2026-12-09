/* Closed store gate: a store taken down while someone has the page open must stop taking orders.

   The storefront asks the worker whether it is still live when it loads, and again at the moment the
   order is placed. A 404 means the store is gone: the page says so in the store's own language and the
   order button stops working. If the worker cannot be reached the page keeps the store open and says
   so in the console - the same choice every time, because a network blip must not close a live shop.

   This gate talks to the live worker (the worker only accepts the real origin), so it runs on demand.
   It always deletes the store it publishes, and exits 3 if it cannot.

   Run: PPT=<puppeteer-core> BASE=<local app> node tests/check-store-closed.js */
const path = require('path');
const fs = require('fs');
/* Evidence never goes to an absolute path: a runner has no /downloads, and a gate that dies writing its
   screenshot is a gate that leaves a live page behind. Default is tests/.evidence, created if missing. */
const EV = process.env.EVIDENCE_DIR || path.join(__dirname, '.evidence');
fs.mkdirSync(EV, { recursive: true });
const shot = async (pg, name) => {
  try { await pg.screenshot({ path: path.join(EV, name) }); }
  catch (e) { console.log('EVIDENCE FAILED ' + name + ': ' + (e && e.message)); process.exit(4); }
};
/* The store this run publishes, on disk, before anything can fail. If the process dies mid-gate the
   workflow's always-step reads this file and takes the store down. A key that exists only in a dead
   runner's localStorage is a page nobody can delete. */
const SPILL = path.join(EV, 'published.jsonl');
const spill = (gate, id, key) => { try { fs.appendFileSync(SPILL, JSON.stringify({ gate, id, key, at: new Date().toISOString() }) + '\n'); } catch (e) { console.log('SPILL FAILED: ' + (e && e.message)); } };
/* Exit codes, one per cause, so a workflow can say what happened instead of guessing:
   0 pass  1 an assertion failed  2 could not publish  3 could not delete (a page may still be up)
   4 evidence could not be written  5 unexpected error */
const pup = require(process.env.PPT || '/tmp/forge/t/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const WORKER = 'https://forge-publish.aethongroup.workers.dev';
const ORIGIN = 'https://aethonforge.pages.dev';
const fail = [];
const chk = (ok, m) => { console.log((ok ? 'PASS ' : 'FAIL ') + m); if (!ok) fail.push(m); };
const wait = ms => new Promise(r => setTimeout(r, ms));

const call = async (path, body) => {
  const r = await fetch(WORKER + path, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify(body) });
  return r.json();
};

(async () => {
  const b = await pup.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'], headless: 'new' });
  const app = await b.newPage();
  await app.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await app.evaluateOnNewDocument(() => { try { localStorage.clear(); localStorage.setItem('forge-tl', 'ar'); localStorage.setItem('forge-ui', JSON.stringify({ lang: 'ar', th: 'dark' })); } catch (e) {} });
  await app.goto(BASE, { waitUntil: 'domcontentloaded' });
  await app.waitForSelector('#cx', { timeout: 20000 }).catch(() => {});
  await wait(2200);
  const html = await app.evaluate(() => {
    window.site = { name: 'قهوة النيل (closed test)', kind: 'site', lang: 'ar', mode: 'store', currency: 'EGP', contact: '+20 106 058 2201',
      pages: [{ t: 'الرئيسية', secs: [] }], products: [{ id: 'p1', name: 'إسبريسو', price: 45, desc: 'قهوة مركزة' }] };
    try { draw(); } catch (e) {}
    return window.pageHtml(window.site, 0, false);
  });
  chk(/id='fshut'/.test(html), 'the storefront carries the closed notice, hidden until it is needed');
  chk(/live='\+Date\.now\(\)|live=/.test(html), 'and the live check is in the page');

  const pub = await call('/publish', { name: 'قهوة النيل (closed test)', files: [{ path: 'index.html', text: html }] });
  chk(pub.ok === true, 'published the test store: ' + JSON.stringify({ ok: pub.ok, id: pub.id }));
  if (!pub.ok || !pub.url) { await b.close(); process.exit(2); }
  spill('closed-store', pub.id, pub.key);
  const url = pub.url;

  const page = await b.newPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await wait(1500);
  const live = await page.evaluate(() => ({ shut: getComputedStyle(document.getElementById('fshut')).display, btn: (document.getElementById('fgo') || {}).disabled }));
  chk(live.shut === 'none', 'while the store is live the notice stays hidden: ' + JSON.stringify(live));

  const ordered = await page.evaluate(() => {
    window.__wa = ''; window.open = function (u) { window.__wa = String(u || ''); return null; };
    const add = [...document.querySelectorAll('button,a')].find(x => /إضافة|^Add$/.test((x.textContent || '').trim()));
    if (add) add.click();
    const ct = document.getElementById('fct'); if (ct) ct.click();
    const ins = [...document.querySelectorAll('input')];
    if (ins[0]) ins[0].value = 'منى';
    if (ins[1]) ins[1].value = '+201000000000';
    const go = document.getElementById('fgo'); if (go) go.click();
    return true;
  });
  await wait(1500);
  const first = await page.evaluate(() => window.__wa || '');
  chk(/^https:\/\/wa\.me\//.test(first), 'a live store still sends the order: ' + first.slice(0, 50));

  const del = await call('/unpublish', { id: pub.id, key: pub.key });
  chk(del.ok === true, 'the store was taken down while the page stayed open: ' + JSON.stringify(del));

  /* the page is still open in the tab. The order button must stop, on the click, not on the next load */
  const second = await page.evaluate(() => {
    window.__wa = '';
    const add = [...document.querySelectorAll('button,a')].find(x => /إضافة|^Add$/.test((x.textContent || '').trim()));
    if (add) add.click();
    const ct = document.getElementById('fct'); if (ct) ct.click();
    const go = document.getElementById('fgo');
    const disabledBefore = go ? go.disabled : null;
    if (go && !go.disabled) go.click();
    return { disabledBefore };
  });
  await wait(2000);
  const after = await page.evaluate(() => ({ wa: window.__wa || '', shut: getComputedStyle(document.getElementById('fshut')).display, btn: (document.getElementById('fgo') || {}).disabled, label: (document.getElementById('fgo') || {}).textContent }));
  chk(after.wa === '', 'the order button produces no WhatsApp message after the store is gone: ' + JSON.stringify({ wa: after.wa.slice(0, 40) }));
  chk(after.shut !== 'none' && after.btn === true, 'and the page says the store is closed and the button is dead: ' + JSON.stringify(after));

  /* the person who had the page open must see it where they are, without scrolling */
  const seen = await page.evaluate(() => {
    const n = document.getElementById('fshut'), g = document.getElementById('fgo');
    const nr = n.getBoundingClientRect(), gr = g.getBoundingClientRect();
    const inView = (r) => r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth;
    return { noticeInView: inView(nr), noticeTop: Math.round(nr.top), orderInView: inView(gr), orderDisabled: g.disabled, orderLabel: g.textContent.trim() };
  });
  chk(seen.noticeInView && seen.noticeTop === 0, 'the closed notice is at the top of the screen without scrolling: ' + JSON.stringify(seen));
  const cartShot = await page.evaluate(() => {
    const ct = document.getElementById('fct'); if (ct && !ct.disabled) ct.click();
    const o = document.getElementById('fcv'); if (o && !o.className.match(/\bon\b/)) o.className = 'fcv on';
    const g = document.getElementById('fgo');
    const adds = [...document.querySelectorAll('[data-add]')].map(x => x.disabled);
    const r = g.getBoundingClientRect();
    return { orderInView: r.top >= 0 && r.bottom <= innerHeight, disabled: g.disabled, label: g.textContent.trim(), addsDisabled: adds.every(Boolean), addCount: adds.length };
  });
  chk(cartShot.orderInView && cartShot.disabled, 'with the cart open the order button is visible and dead: ' + JSON.stringify(cartShot));
  chk(cartShot.addCount > 0 && cartShot.addsDisabled, 'and every add-to-cart control is dead too, so the page does not look open: ' + JSON.stringify(cartShot));
  await shot(page, 'closed-01-store-gone.png');

  /* nothing fixed to the bottom may sit on the last line of the page. Measured with the cart closed:
     the cart is a full-screen dialog, and a dialog covering the page is not the defect this tests. */
  await page.evaluate(() => { const o = document.getElementById('fcv'); if (o) o.className = 'fcv'; });
  await wait(300);
  const overlap = await page.evaluate(() => {
    window.scrollTo(0, document.body.scrollHeight);
    const f = document.querySelector('footer .w') || document.querySelector('footer');
    const last = f ? f.getBoundingClientRect() : null;
    const fixed = [...document.querySelectorAll('body *')].filter(e => getComputedStyle(e).position === 'fixed' && getComputedStyle(e).display !== 'none' && e.id !== 'fshut');
    const hits = fixed.map(e => { const r = e.getBoundingClientRect(); return { id: e.id || e.className, top: Math.round(r.top), bottom: Math.round(r.bottom) }; })
      .filter(r => last && r.bottom > last.top && r.top < last.bottom);
    return { footerTop: last ? Math.round(last.top) : null, footerBottom: last ? Math.round(last.bottom) : null, fixedCount: fixed.length, hits };
  });
  chk(overlap.hits.length === 0, 'no fixed element sits on the last line of the page at 390x844: ' + JSON.stringify(overlap));

  /* a fresh load of the same dead link cannot even start an order */
  const fresh = await b.newPage();
  await fresh.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const r = await fresh.goto(url, { waitUntil: 'domcontentloaded' }).catch(() => null);
  await wait(1500);
  const freshState = await fresh.evaluate(() => ({ shut: (document.getElementById('fshut') || {}) ? getComputedStyle(document.getElementById('fshut')).display : 'no-page', btn: (document.getElementById('fgo') || {}).disabled }));
  /* the worker caches a published page for up to a minute, so a fresh visit may still be served the
     page itself; what must never happen is a cached page taking an order, so the check on load has to
     have closed it either way. */
  chk((r ? r.status() : 0) === 404 || (freshState.shut !== 'none' && freshState.btn === true),
    'a fresh visit is either 404 or closed on arrival: status=' + (r ? r.status() : 'none') + ' ' + JSON.stringify(freshState));

  chk(errs.length === 0, 'no page errors on the storefront (' + errs.length + ')');
  await b.close();
  const gone = await fetch(url).then(x => x.status).catch(() => 0);
  if (gone !== 404) { console.log('LEFT BEHIND: ' + url + ' id=' + pub.id); process.exit(3); }
  console.log(fail.length ? 'CLOSED STORE FAILED: ' + fail.length + ' step(s)' : 'closed store gate passed: a live store sends orders, a dead one stops and says so');
  process.exit(fail.length ? 1 : 0);
})().catch(e => { console.log('CLOSED STORE ERROR ' + (e && e.message)); process.exit(5); });
