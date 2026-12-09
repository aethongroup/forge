/* Glass gate: the surfaces we control are translucent with a blur and a hairline, never a flat fill, and the rows
   inside the owner panel carry their own solid card so a row never reads as dimmed by what is behind the sheet. */
const pup = require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core');
const { assertSubject } = require('./lib/subject.js');
const U = process.argv[2] || process.env.BASE || 'http://127.0.0.1:8099/';
(async () => {
  const b = await pup.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  let fail = 0;
  const chk = (ok, m) => { if (ok) console.log('PASS ' + m); else { console.log('FAIL ' + m); fail++; } };
  for (const th of ['dark', 'light']) {
    const p = await b.newPage(); await p.setViewport({ width: 390, height: 844 });
    await p.evaluateOnNewDocument(t => { try { localStorage.setItem('forge-ui', JSON.stringify({ lang: 'en', theme: t })) } catch (e) {} }, th);
    await p.goto(U, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#cx', { timeout: 15000 }).catch(() => {});
    await assertSubject(p, { marker: '#cx' });
    await new Promise(r => setTimeout(r, 2400));
    const r = await p.evaluate(() => {
      const read = (el) => { if (!el) return null; const c = getComputedStyle(el);
        const m = c.backgroundColor.match(/rgba?\(([^)]+)\)/); const parts = m ? m[1].split(',').map(Number) : [];
        return { alpha: parts.length === 4 ? parts[3] : 1, blur: (c.backdropFilter || c.webkitBackdropFilter || 'none'), border: c.borderTopWidth + ' ' + c.borderTopColor };
      };
      window.site = { name: 'Nile Cafe', kind: 'site', mode: 'store', lang: 'en', currency: 'EGP', pages: [{ t: 'Home', secs: [] }], contact: '+20 106 058 2201',
        products: [{ id: 'p1', name: 'Espresso', price: 45, desc: 'double shot', cat: 'Drinks' }] };
      document.getElementById('stb').click();
      const row = [...document.querySelectorAll('#fvstb > div')].find(e => /border-radius: 12px/.test(e.getAttribute('style') || ''));
      return { cxin: read(document.getElementById('cxin')), send: read(document.getElementById('cxsend')),
        tools: read(document.getElementById('cxtools')), chip: read(document.querySelector('#cxtools .chip')),
        sheet: read(document.getElementById('fvst')), row: read(row),
        sheetHair: getComputedStyle(document.getElementById('fvst')).borderTopWidth };
    });
    for (const [k, v] of Object.entries(r)) {
      if (!v || typeof v !== 'object' || k === 'row') continue;
      chk(v.alpha < 1 && v.blur !== 'none', th + ': ' + k + ' is translucent with a blur (alpha ' + v.alpha + ', ' + String(v.blur).slice(0, 16) + ')');
    }
    chk(parseFloat(r.sheetHair) > 0, th + ': the panel keeps its hairline at the top edge (' + r.sheetHair + ')');
    chk(r.row && r.row.alpha >= 1, th + ': a row inside the panel carries its own solid card (alpha ' + (r.row && r.row.alpha) + ')');
    await p.close();
  }
  await b.close();
  console.log(fail ? ('glass gate failed: ' + fail) : 'glass gate passed');
  process.exit(fail ? 1 : 0);
})();
