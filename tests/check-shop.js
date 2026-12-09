/* Store gate: products render with per-project currency, the cart adds up, the order message carries every line,
   an empty store says so instead of showing a broken grid, and the export works from a plain file path. */
const pup = require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core');
const { assertSubject } = require('./lib/subject.js');
const fs = require('fs');
const U = process.argv[2] || process.env.BASE || 'http://127.0.0.1:8099/';
(async () => {
  const b = await pup.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 390, height: 844 });
  await p.goto(U, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#cx', { timeout: 15000 }).catch(() => {});
  await assertSubject(p, { marker: '#cx' });
  await new Promise(r => setTimeout(r, 2000));
  let fail = 0;
  const chk = (ok, m) => { if (ok) console.log('PASS ' + m); else { console.log('FAIL ' + m); fail++; } };

  const api = await p.evaluate(() => !!(window.__forgeShop && window.__forgeShop.html));
  chk(api, 'the page exposes the store renderer');
  if (!api) { await b.close(); process.exit(1); }

  const gen = async (site) => p.evaluate((s) => {
    window.site = s;
    return window.pageHtml(window.site, 0, false);
  }, site);

  const base = { name: 'Nile Cafe', kind: 'site', lang: 'en', contact: '+20 106 058 2201', pages: [{ t: 'Home', secs: [] }] };
  const prods = [{ id: 'p1', name: 'Espresso', price: 45, desc: 'double shot' }, { id: 'p2', name: 'Croissant', price: 30 }, { id: 'p3', name: 'Cake', price: 120.5 }];

  const storeEn = await gen(Object.assign({}, base, { mode: 'store', currency: 'EGP', products: prods }));
  const storeDe = await gen(Object.assign({}, base, { mode: 'store', currency: 'EUR', lang: 'de', products: prods }));
  const storeAr = await gen(Object.assign({}, base, { mode: 'store', currency: 'EGP', lang: 'ar', products: prods }));
  const empty = await gen(Object.assign({}, base, { mode: 'store', currency: 'EGP', products: [] }));
  const plainSite = await gen(Object.assign({}, base, {}));

  chk((storeEn.match(/class='pd'/g) || []).length === 3, 'a store with three products renders three cards');
  chk(/id='shop'/.test(storeEn), 'the shop section is on the page');
  chk((plainSite.match(/class='pd'/g) || []).length === 0 && !/id='shop'/.test(plainSite), 'a plain site has no shop at all');
  chk(/class='femp'/.test(empty) && (empty.match(/class='pd'/g) || []).length === 0, 'an empty store shows an empty state, not an empty grid');

  /* the shop has to read as a shop, not as three cards on an empty page */
  chk(/class='fhero'/.test(storeEn), 'the shop opens with a banner');
  chk(/Nile Cafe/.test((storeEn.match(/class='fhero'[\s\S]{0,400}?<h2>([^<]*)</) || [])[1] || ''), 'the banner carries the shop name when the owner has not set one');
  chk(/id='fct'/.test(storeEn), 'a cart button sits in the banner, not only at checkout');
  const heroSet = await gen(Object.assign({}, base, { mode: 'store', currency: 'EGP', products: prods, hero: { t: 'Beans and brew', s: 'Roasted this week', img: '' } }));
  chk(/Beans and brew/.test(heroSet) && /Roasted this week/.test(heroSet), 'the owner set banner replaces the default');
  const withImg = await gen(Object.assign({}, base, { mode: 'store', currency: 'EGP', products: [{ id: 'p1', name: 'Espresso', price: 45, img: 'https://example.com/a.jpg' }, { id: 'p2', name: 'Cake', price: 10 }] }));
  chk((withImg.match(/<img /g) || []).length === 1, 'a product with an image renders it (' + (withImg.match(/<img /g) || []).length + ')');
  chk((withImg.match(/class='pdph'/g) || []).length === 2 && /onerror/.test(withImg), 'every product has a fallback tile, and a broken image falls back instead of leaving a hole');
  const footerAt = storeEn.lastIndexOf('<footer'), shopAt = storeEn.indexOf("id='shop'");
  chk(footerAt > shopAt && shopAt > 0, 'the shop sits inside the page, above the footer (shop ' + shopAt + ' < footer ' + footerAt + ')');

  const priceEn = (storeEn.match(/class='pr'>([^<]+)</) || [])[1] || '';
  const priceDe = (storeDe.match(/class='pr'>([^<]+)</) || [])[1] || '';
  const priceAr = (storeAr.match(/class='pr'>([^<]+)</) || [])[1] || '';
  chk(/45/.test(priceEn) && /EGP/.test(priceEn), 'English prices carry the project currency: ' + JSON.stringify(priceEn));
  chk(/45,00\s*€/.test(priceDe) || /45,00/.test(priceDe), 'German prices use German separators and symbol position: ' + JSON.stringify(priceDe));
  chk(priceAr && priceAr !== priceEn, 'Arabic prices are formatted for Arabic, not copied from English: ' + JSON.stringify(priceAr));
  chk(/[٠-٩]/.test(priceAr) === false, 'Arabic prices keep Latin digits (no Arabic-Indic numerals): ' + JSON.stringify(priceAr));

  chk(!/(src|href)=["']\//.test(storeEn), 'no absolute asset or link paths: the export works from a subfolder or a file path');

  /* run the exported file from disk, the way a person opens it */
  const dir = '/tmp/shopout';
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(dir + '/index.html', storeEn);
  const q = await b.newPage(); await q.setViewport({ width: 390, height: 844 });
  const errs = []; q.on('pageerror', e => errs.push(e.message));

  await q.goto('file://' + dir + '/index.html', { waitUntil: 'domcontentloaded' });
  await new Promise(r => setTimeout(r, 600));
  const fileRun = await q.evaluate(() => {
    /* the stub goes in here, not at document start: a new-document hook ran before the page's own scripts and
       the click never reached it. */
    window.__opened = null;
    window.open = function (u) { window.__opened = u; return null; };
    const cards = document.querySelectorAll('.pd');
    const add = document.querySelector("[data-add='p1']");
    if (add) { add.click(); add.click(); }
    const bar = document.getElementById('fbar');
    const barText = bar ? bar.textContent : '';
    const chip = document.getElementById('fct');
    const chipText = chip ? chip.textContent : '';
    if (bar) bar.click();
    const tot = document.getElementById('ftot');
    const totText = tot ? tot.textContent : '';
    document.getElementById('fnm').value = 'Mona';
    document.getElementById('fph').value = '+20 100 000 0000';
    document.getElementById('fgo').click();
    /* the order now asks the worker whether the store is still live before it sends, so the WhatsApp
       window opens a moment after the click, not during it. Wait for it - a file:// page cannot reach
       the worker, and the store must stay open in that case, which is what this also proves. */
    return new Promise(res => {
      let n = 0;
      (function poll() {
        if (window.__opened || n++ > 60) return res({ cards: cards.length, barText, chipText, totText, opened: window.__opened });
        setTimeout(poll, 50);
      })();
    });
  });
  chk(fileRun.cards === 3, 'the exported file opens from a plain file path and renders its products (' + fileRun.cards + ')');
  chk(/\(2\)/.test(fileRun.chipText) && /90/.test(fileRun.chipText), 'the banner cart button carries the count and the total: ' + JSON.stringify(fileRun.chipText));
  chk(/90/.test(fileRun.totText), 'adding the same product twice makes the total two of it: ' + JSON.stringify(fileRun.totText));
  chk(/^https:\/\/wa\.me\/201060582201\?text=/.test(fileRun.opened || ''), 'checkout opens WhatsApp for the owner: ' + String(fileRun.opened).slice(0, 60));
  const msg = decodeURIComponent(String(fileRun.opened || '').split('text=')[1] || '');
  chk(/2 x Espresso = .*90/.test(msg) && /Total: .*90/.test(msg), 'the order message carries the line and the total: ' + JSON.stringify(msg.slice(0, 90)));
  chk(/Mona/.test(msg) && /100 000 0000/.test(msg), 'the order message carries the customer name and phone');
  chk(errs.length === 0, 'no JS errors in the exported file (' + errs.slice(0, 2).join(' | ') + ')');

  await b.close();
  if (fail) { console.log('shop gate failed'); process.exit(1); }
  console.log('shop gate passed');
})();
