/* Tracking gate: a published site carries a Facebook pixel and Google Analytics only when the owner
   set an id, never otherwise, and an id that is not an id cannot inject anything into the page.

   Three cases, all from the app's own page builder:
     1. no ids  -> no fbq, no gtag, no facebook.com/tr anywhere in the page;
     2. both ids -> fbq('init', <pixel>) plus the noscript pixel, gtag('config', <ga>), each exactly once;
     3. hostile ids -> the emitted page carries only the sanitised id, so no tag, quote or bracket from
        the input survives into the markup.
   Run from the repo root: BASE=http://127.0.0.1:8099/ PPT=<puppeteer-core> node tests/check-tracking.js */
const pup = require(process.env.PPT || '/tmp/forge/t/node_modules/puppeteer-core');
const U = process.argv[2] || process.env.BASE || 'http://127.0.0.1:8099/';
const fail = [];
const chk = (ok, m) => { console.log((ok ? 'PASS ' : 'FAIL ') + m); if (!ok) fail.push(m); };
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const b = await pup.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage();
  await p.setViewport({ width: 390, height: 844 });
  await p.goto(U, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#cx', { timeout: 20000 }).catch(() => {});
  await wait(2200);

  const render = (extra) => p.evaluate((x) => {
    window.site = Object.assign({ name: 'Nile Cafe', kind: 'site', lang: 'en', pages: [{ t: 'Home', secs: [] }] }, x);
    try { draw(); } catch (e) {}
    return window.pageHtml(window.site, 0, false);
  }, extra);

  const none = await render({});
  chk(!/fbq|connect\.facebook\.net|facebook\.com\/tr/.test(none), 'no ids: the page carries no Facebook pixel at all');
  chk(!/googletagmanager|gtag\(/.test(none), 'no ids: the page carries no Google Analytics at all');

  const both = await render({ pixel: '123456789012345', ga: 'G-ABC123XYZ' });
  chk((both.match(/fbq\('init','123456789012345'\)/g) || []).length === 1, 'the pixel is initialised once with the owner\'s id');
  chk(/facebook\.com\/tr\?id=123456789012345/.test(both), 'and the noscript pixel carries the same id');
  chk(/connect\.facebook\.net\/en_US\/fbevents\.js/.test(both), 'the pixel loads from Facebook\'s own script');
  chk((both.match(/gtag\('config','G-ABC123XYZ'\)/g) || []).length === 1, 'Analytics is configured once with the owner\'s id');
  chk(/googletagmanager\.com\/gtag\/js\?id=G-ABC123XYZ/.test(both), 'and loads from Google\'s own script');

  /* the path a person takes: type the ids into the panel's own fields, press its own save, and read
     what the store then publishes. The builder can be right while the field never reaches it. */
  const typed = await p.evaluate(() => {
    window.site = Object.assign({ name: 'Nile Cafe', kind: 'store', lang: 'en', currency: 'EGP', products: [], pages: [{ t: 'Home', secs: [] }] });
    const stb = document.getElementById('stb');
    if (stb) stb.click();
    const tb = document.getElementById('fvstt_settings');
    if (tb) tb.click();
    const px = document.getElementById('fvstf_px'), ga = document.getElementById('fvstf_ga'), sv = document.getElementById('fvstf_savetrk');
    if (px) px.value = '112233445566778';
    if (ga) ga.value = 'G-TYPED1234';
    if (sv) sv.click();
    const html = window.pageHtml(window.site, 0, false);
    return { fields: !!px && !!ga && !!sv, pixel: window.site.pixel, ga: window.site.ga, html: html };
  });
  chk(typed.fields, 'the settings panel has a pixel field, an Analytics field and a save button');
  chk(typed.pixel === '112233445566778', 'the typed pixel id reaches the store: ' + JSON.stringify(typed.pixel));
  chk(typed.ga === 'G-TYPED1234', 'the typed Analytics id reaches the store: ' + JSON.stringify(typed.ga));
  chk(/fbq\('init','112233445566778'\)/.test(typed.html), 'and the page the store publishes carries the typed pixel');
  chk(/gtag\('config','G-TYPED1234'\)/.test(typed.html), 'and the typed Analytics id');

  const hostile = await render({ pixel: '"><script>alert(1)</script>', ga: "G-1';alert(2)//" });
  const head = hostile.slice(0, hostile.indexOf('<style>'));
  chk(!/alert\(/.test(hostile), 'a hostile id cannot put a script into the page');
  chk(!/"><script/.test(hostile), 'and cannot break out of the attribute it sits in');
  chk(/fbq\('init','1'\)|fbq\('init',''\)/.test(head) || !/fbq\('init'/.test(head), 'the pixel id is reduced to digits or dropped: ' + JSON.stringify((head.match(/fbq\('init','([^']*)'\)/) || [])[1] || 'dropped'));
  const hpx = (head.match(/fbq\('init','([^']*)'\)/) || [])[1] || '';
  const hga = (head.match(/gtag\('config','([^']*)'\)/) || [])[1] || '';
  chk(/^[0-9]*$/.test(hpx), 'the pixel id that reaches the page is digits only: ' + JSON.stringify(hpx));
  chk(/^[A-Za-z0-9-]*$/.test(hga), 'the Analytics id that reaches the page is letters, digits and dashes only: ' + JSON.stringify(hga));
  chk(!/[<>"'`();\/\\]/.test(hpx + hga), 'no quoting, bracket or script character from the hostile input reaches an id: ' + JSON.stringify(hpx + hga));

  const store = await render({ mode: 'store', currency: 'EGP', products: [{ id: 'p1', name: 'Espresso', price: 45 }], pixel: '987654321098765' });
  chk(/fbq\('init','987654321098765'\)/.test(store) && /id='shop'/.test(store), 'a store carries the pixel and its shop in the same page');

  await b.close();
  console.log(fail.length ? 'TRACKING FAILED: ' + fail.length + ' step(s)' : 'tracking gate passed: nothing without an id, both tags with one, and no injection through either');
  process.exit(fail.length ? 1 : 0);
})().catch(e => { console.log('TRACKING ERROR ' + (e && e.message)); process.exit(1); });
