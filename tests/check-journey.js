/* Journey gate: one person, Arabic, a phone-sized viewport, from an empty store panel to a recorded
   order - the path a customer of his actually walks. Every step asserts, so a break anywhere in the
   chain fails the ship instead of showing up as a nice screenshot nobody re-ran.

   Steps: the app opens in Arabic and RTL -> the Store panel opens with its tabs and says it is empty
   -> a product is added through the panel form and reaches the project -> the storefront renders it
   in Arabic with a placeholder glyph, not clipped initials -> the cart adds up -> the checkout builds
   the WhatsApp order message with every line, the total, the name and the phone -> the owner records
   that order and the Orders tab lists it -> the tab you are on looks different from the ones you are not.

   Nothing here publishes. Publishing and unpublishing are the worker's own contract and are checked
   separately; this gate must stay offline so it can run on every ship.

   Run from the repo root: BASE=http://127.0.0.1:8099/ PPT=<puppeteer-core> node tests/check-journey.js */
const pup = require(process.env.PPT || '/tmp/forge/t/node_modules/puppeteer-core');
const U = process.argv[2] || process.env.BASE || 'http://127.0.0.1:8099/';
const fail = [];
const chk = (ok, m) => { console.log((ok ? 'PASS ' : 'FAIL ') + m); if (!ok) fail.push(m); };
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const b = await pup.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'], headless: 'new' });
  const p = await b.newPage();
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await p.evaluateOnNewDocument(() => {
    try { localStorage.clear(); localStorage.setItem('forge-tl', 'ar'); localStorage.setItem('forge-ui', JSON.stringify({ lang: 'ar', th: 'dark' })); } catch (e) {}
  });
  const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  await p.goto(U, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#cx', { timeout: 20000 }).catch(() => {});
  await wait(2400);

  const home = await p.evaluate(() => ({ dir: document.documentElement.dir, lang: document.documentElement.lang, store: !!document.getElementById('stb') }));
  chk(home.dir === 'rtl' && /^ar/.test(home.lang), 'the app opens right-to-left in Arabic: ' + JSON.stringify(home));
  chk(home.store, 'the Store action is on the page');

  const panel = await p.evaluate(() => {
    window.site = { name: 'قهوة النيل', kind: 'site', lang: 'ar', mode: 'store', currency: 'EGP', contact: '+20 106 058 2201', pages: [{ t: 'الرئيسية', secs: [] }], products: [] };
    try { draw(); } catch (e) {}
    document.getElementById('stb').click();
    const d = document.getElementById('fvst');
    return { open: d ? d.classList.contains('on') : false, tabs: [...document.querySelectorAll('#fvsttb button')].map(x => x.id), empty: /مفيش منتجات|No products/.test((document.getElementById('fvstb') || {}).textContent || '') };
  });
  chk(panel.open && panel.tabs.length === 3, 'the panel opens with its three tabs: ' + JSON.stringify(panel.tabs));
  chk(panel.empty, 'an empty store says it is empty instead of showing a blank list');

  await wait(500);
  const added = await p.evaluate(() => {
    const add = [...document.querySelectorAll('#fvstb .chip')].find(x => /إضافة|^Add$/.test(x.textContent.trim()));
    if (!add) return { err: 'no add control', chips: [...document.querySelectorAll('#fvstb .chip')].map(c => c.textContent.trim()) };
    add.click();
    const ins = [...document.querySelectorAll('#fvstb input')];
    if (ins[0]) ins[0].value = 'إسبريسو';
    if (ins[1]) ins[1].value = '45';
    if (ins[2]) ins[2].value = 'قهوة مركزة';
    const save = [...document.querySelectorAll('#fvstb .chip')].find(x => /حفظ|^Save$/.test(x.textContent.trim()));
    if (save) save.click();
    const pr = (window.site.products || [])[0] || {};
    return { n: (window.site.products || []).length, name: pr.name, price: pr.price, listed: (document.getElementById('fvstb') || {}).textContent.includes('إسبريسو') };
  });
  chk(added.n === 1 && added.name === 'إسبريسو' && Number(added.price) === 45, 'the product reaches the project from the panel form: ' + JSON.stringify(added));
  chk(added.listed === true, 'and shows in the panel list straight away');

  const page = await p.evaluate(() => {
    const h = window.pageHtml(window.site, 0, false);
    return { bytes: h.length, shop: /id='shop'/.test(h), cards: (h.match(/class='pd'/g) || []).length, svg: /class='pdph'><svg/.test(h), initials: /class='pdph'>[^<]/.test(h) };
  });
  chk(page.shop && page.cards === 1, 'the storefront renders the shop with that one product: ' + JSON.stringify(page));
  chk(page.svg === true && page.initials === false, 'the card placeholder is a glyph, not clipped letters of the name');

  /* the customer's half, from the page the app produces */
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-journey-'));
  const file = path.join(dir, 'store.html');
  fs.writeFileSync(file, await p.evaluate(() => window.pageHtml(window.site, 0, false)));
  const c = await b.newPage();
  await c.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const cerr = [];
  c.on('pageerror', e => cerr.push(String(e)));
  await c.goto('file://' + file, { waitUntil: 'domcontentloaded' });
  await wait(700);
  const cust = await c.evaluate(() => ({ dir: document.documentElement.dir, cards: document.querySelectorAll('.pd').length, title: document.title }));
  chk(cust.dir === 'rtl' && cust.cards === 1, 'the published page is right-to-left with the product on it: ' + JSON.stringify(cust));

  const cart = await c.evaluate(() => {
    const add = [...document.querySelectorAll('button,a')].find(x => /إضافة|^Add$/.test((x.textContent || '').trim()));
    if (add) add.click();
    const ct = document.getElementById('fct');
    if (ct) ct.click();
    return { clicked: !!add, text: (document.body.textContent.match(/إجمالي[^]{0,30}/) || [''])[0] };
  });
  chk(cart.clicked && /45/.test(cart.text), 'the cart adds the product and totals it: ' + JSON.stringify(cart));

  await c.evaluate(() => { window.__wa = ''; window.open = function (u) { window.__wa = String(u || ''); return null; }; });
  const filled = await c.evaluate(() => {
    const ins = [...document.querySelectorAll('input')];
    const set = (el, v) => { if (!el) return false; el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; };
    return { name: set(ins[0], 'منى'), phone: set(ins[1], '+201000000000') };
  });
  await c.evaluate(() => {
    const go = [...document.querySelectorAll('button,a')].find(x => /كمّل الطلب على واتساب|Complete the order/.test(x.textContent || ''));
    if (go) go.click();
  });
  await wait(900);
  const wa = await c.evaluate(() => window.__wa || '');
  const msg = wa ? decodeURIComponent((wa.split('text=')[1] || '')) : '';
  chk(filled.name && filled.phone, 'the customer can give a name and a phone: ' + JSON.stringify(filled));
  chk(/^https:\/\/wa\.me\/\d+/.test(wa), 'checkout opens WhatsApp for the owner: ' + wa.slice(0, 60));
  chk(/إسبريسو/.test(msg) && /45/.test(msg) && /منى/.test(msg) && /\+201000000000/.test(msg), 'the order message carries the line, the total, the name and the phone: ' + JSON.stringify(msg.replace(/\n/g, ' | ')));

  /* the owner's half: record that order and read it back */
  const rec = await p.evaluate(() => {
    document.getElementById('fvstt_orders').click();
    const chips = [...document.querySelectorAll('#fvstb .chip')];
    const add = chips.find(x => /سجّل طلب|Record/.test(x.textContent.trim()));
    if (add) add.click();
    const ins = [...document.querySelectorAll('#fvstb input')];
    if (ins[0]) ins[0].value = 'منى';
    if (ins[1]) ins[1].value = 'إسبريسو × 1';
    if (ins[2]) ins[2].value = '45';
    const save = [...document.querySelectorAll('#fvstb .chip')].find(x => /احفظ الطلب|^Save$/.test(x.textContent.trim()));
    if (save) save.click();
    return { orders: (window.site.orders || []).length, listed: /منى/.test((document.getElementById('fvstb') || {}).textContent || '') };
  });
  chk(rec.orders === 1 && rec.listed, 'the owner records the order and the Orders tab lists it: ' + JSON.stringify(rec));

  const tabs = await p.evaluate(() => [...document.querySelectorAll('#fvsttb button')].map(x => ({ id: x.id, bg: getComputedStyle(x).backgroundColor })));
  const active = tabs.filter(t => t.id === 'fvstt_orders')[0] || {};
  const others = tabs.filter(t => t.id !== 'fvstt_orders');
  chk(others.length === 2 && others.every(t => t.bg !== active.bg), 'the tab you are on looks different from the ones you are not: ' + JSON.stringify(tabs));

  chk(errs.length === 0 && cerr.length === 0, 'no page errors in the app (' + errs.length + ') or the storefront (' + cerr.length + ')');

  await b.close();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(fail.length ? 'JOURNEY FAILED: ' + fail.length + ' step(s)' : 'journey gate passed: empty panel to recorded order, in Arabic');
  process.exit(fail.length ? 1 : 0);
})().catch(e => { console.log('JOURNEY ERROR ' + (e && e.message)); process.exit(1); });
