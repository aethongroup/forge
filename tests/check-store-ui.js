/* Store dashboard gate: the owner adds, edits and deletes products from a panel, switches the project to a store,
   sets the currency, and records orders - and every one of those reaches the site or the saved project. */
const pup = require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core');
const { assertSubject } = require('./lib/subject.js');
const U = process.argv[2] || process.env.BASE || 'http://127.0.0.1:8099/';
(async () => {
  const b = await pup.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 390, height: 844 });
  await p.goto(U, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#cx', { timeout: 15000 }).catch(() => {});
  await assertSubject(p, { marker: '#cx' });
  await new Promise(r => setTimeout(r, 2200));
  let fail = 0;
  const chk = (ok, m) => { if (ok) console.log('PASS ' + m); else { console.log('FAIL ' + m); fail++; } };

  const api = await p.evaluate(() => !!(window.__forgeStore && window.__forgeStore.open));
  chk(api, 'the page exposes the store dashboard');
  if (!api) { await b.close(); process.exit(1); }

  const chip = await p.evaluate(() => { const c = document.getElementById('stb'); return { present: !!c, label: c ? c.textContent.trim() : '' } });
  chk(chip.present && /Store|Shop|المتجر/.test(chip.label), 'a Store action sits in the preview row: ' + JSON.stringify(chip));

  const empty = await p.evaluate(() => {
    window.site = { name: 'Nile Cafe', kind: 'site', lang: 'en', pages: [{ t: 'Home', secs: [] }], contact: '+20 106 058 2201' };
    document.getElementById('stb').click();
    const d = document.getElementById('fvst');
    return { open: d && d.classList.contains('on'), tabs: [...document.querySelectorAll('#fvsttb button')].map(x => x.id), text: (document.getElementById('fvstb') || {}).textContent || '' };
  });
  chk(empty.open === true && empty.tabs.length === 3, 'the panel opens with Products, Settings and Orders: ' + JSON.stringify(empty.tabs));
  chk(/No products yet/.test(empty.text), 'with no products it says so instead of showing an empty list');

  const added = await p.evaluate(() => {
    [...document.querySelectorAll('#fvstb .chip')].find(x => /^Add$/.test(x.textContent.trim())).click();
    const inputs = [...document.querySelectorAll('#fvstb input')];
    inputs[0].value = 'Espresso'; inputs[1].value = '45'; inputs[2].value = 'double shot';
    [...document.querySelectorAll('#fvstb .chip')].find(x => /^Save$/.test(x.textContent.trim())).click();
    return { n: (window.site.products || []).length, name: (window.site.products || [{}])[0].name, price: (window.site.products || [{}])[0].price, listed: (document.getElementById('fvstb') || {}).textContent.includes('Espresso') };
  });
  chk(added.n === 1 && added.name === 'Espresso' && added.price === 45, 'saving the form puts the product on the project: ' + JSON.stringify(added));
  chk(added.listed === true, 'the product shows in the panel list straight away');

  const toStore = await p.evaluate(() => {
    document.getElementById('fvstt_settings').click();
    document.getElementById('fvstm_store').click();
    return { mode: window.site.mode };
  });
  chk(toStore.mode === 'store', 'the Settings tab switches the project to a store: ' + JSON.stringify(toStore));

  const onSite = await p.evaluate(() => {
    const h = window.pageHtml(window.site, 0, false);
    return { shop: /id='shop'/.test(h), card: (h.match(/class='pd'/g) || []).length, price: (h.match(/class='pr'>([^<]+)</) || [])[1] || '' };
  });
  chk(onSite.shop && onSite.card === 1, 'the site now renders the shop with that one product (' + onSite.card + ')');
  chk(/45/.test(onSite.price), 'the product price reaches the page: ' + JSON.stringify(onSite.price));

  const cur = await p.evaluate(() => {
    document.getElementById('fvstt_settings').click();
    const i = document.getElementById('fvstf_cur');
    i.value = 'eur';
    /* by id, not by label: the panel speaks the locale now, so the English text is not there to match */
    document.getElementById('fvstf_savecur').click();
    window.site.lang = 'de';
    const h = window.pageHtml(window.site, 0, false);
    return { code: window.site.currency, price: (h.match(/class='pr'>([^<]+)</) || [])[1] || '' };
  });
  chk(cur.code === 'EUR', 'the currency is saved upper-cased on the project: ' + JSON.stringify(cur.code));
  chk(/45,00\s*€/.test(cur.price), 'and the page renders it the German way for a German project: ' + JSON.stringify(cur.price));

  const hero = await p.evaluate(() => {
    document.getElementById('fvstt_settings').click();
    document.getElementById('fvstf_ht').value = 'Nile Cafe Beans';
    document.getElementById('fvstf_hs').value = 'Roasted this week';
    document.getElementById('fvstf_savehero').click();
    const h = window.pageHtml(window.site, 0, false);
    return { saved: window.site.hero, title: /Nile Cafe Beans/.test(h), line: /Roasted this week/.test(h), hero: /class='fhero'/.test(h) };
  });
  chk(hero.saved.t === 'Nile Cafe Beans' && hero.saved.s === 'Roasted this week', 'the shop look is saved on the project: ' + JSON.stringify(hero.saved));
  chk(hero.hero && hero.title && hero.line, 'and the page renders it as a banner: ' + JSON.stringify({ h: hero.hero, t: hero.title, l: hero.line }));

  const cats = await p.evaluate(() => {
    const P = window.site.products;
    const keep = JSON.parse(JSON.stringify(P));
    P.length = 0;
    for (let i = 0; i < 8; i++) P.push({ id: 'p' + i, name: 'Item ' + i, price: 10 + i, desc: '', img: '', cat: i < 4 ? 'Drinks' : 'Food' });
    window.site.mode = 'store';
    const h = window.pageHtml(window.site, 0, false);
    P.length = 0; keep.forEach(x => P.push(x));
    return { groups: (h.match(/class='fcat'/g) || []).length, drinks: /Drinks/.test(h), food: /Food/.test(h), restored: P.length };
  });
  chk(cats.groups === 2 && cats.drinks && cats.food && cats.restored === 1, 'more than a handful of products group under their categories: ' + JSON.stringify(cats));

  const ord = await p.evaluate(() => {
    document.getElementById('fvstt_orders').click();
    const inputs = [...document.querySelectorAll('#fvstb input')];
    inputs[0].value = 'Mona'; inputs[1].value = '2 Espresso'; inputs[2].value = '90';
    [...document.querySelectorAll('#fvstb .chip')].find(x => /Save order/.test(x.textContent.trim())).click();
    return { n: (window.site.orders || []).length, text: (document.getElementById('fvstb') || {}).textContent.includes('Mona') };
  });
  chk(ord.n === 1 && ord.text === true, 'recording an order keeps it on the project and lists it: ' + JSON.stringify(ord));

  /* Deleting is two presses on the control now, and this no longer stubs confirm(): the whole point of
     the change is that the delete does not go through a browser dialog at all, so a test that answered one
     would be measuring a path that no longer exists. It asserts more than before: the first press must
     change nothing and must name the product it is about to remove. */
  const del = await p.evaluate(() => {
    document.getElementById('fvstt_products').click();
    const row = [...document.querySelectorAll('#fvstb .chip')].find(x => x.textContent.trim() === '\u{1F5D1}');
    const before = (window.site.products || []).length;
    row.click();
    const armed = row.getAttribute('data-armed') === '1';
    const label = row.textContent;
    const afterFirst = (window.site.products || []).length;
    row.click();
    return { before, afterFirst, afterSecond: (window.site.products || []).length, armed, label, emptyAgain: (document.getElementById('fvstb') || {}).textContent.includes('No products yet') };
  });
  chk(del.afterFirst === del.before && del.armed === true && /Delete|\u0627\u0645\u0633\u062d/.test(del.label),
      'the first press only arms the delete and names what it removes: ' + JSON.stringify(del));
  chk(del.afterSecond === 0 && del.emptyAgain === true, 'the second press deletes the product and the panel says it is empty: ' + JSON.stringify(del));

  const saved = await p.evaluate(() => {
    let all = '';
    for (let i = 0; i < localStorage.length; i++) all += localStorage.getItem(localStorage.key(i)) || '';
    return all.includes('Mona');
  });
  chk(saved === true, 'the order is in the saved project, not only in memory');

  await b.close();
  if (fail) { console.log('store dashboard gate failed'); process.exit(1); }
  console.log('store dashboard gate passed');
})();
