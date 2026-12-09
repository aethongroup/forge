/* Toolbar gate: every button in #cxtools is fully on screen at phone widths, in both directions.
   Before this the row was a horizontal scroller with no visible end: at 360px WhatsApp and Store sat
   outside the viewport (scrollWidth 496 against 360) and at 320px in Arabic the store button started at
   x=-84, so the two buttons a person is least likely to go looking for were the two that fell off.
   The floor is 6 buttons checked at each of 4 width/language pairs, 0 allowed outside the viewport. */
const pup = require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core');
const { assertSubject } = require('./lib/subject.js');
const U = process.argv[2] || process.env.BASE || 'http://127.0.0.1:8099/';
(async () => {
  const b = await pup.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  let fail = 0;
  const chk = (ok, m) => { if (ok) console.log('PASS ' + m); else { console.log('FAIL ' + m); fail++; } };
  let checked = 0, outside = 0, combos = 0;
  for (const w of [390, 360, 320]) {
    for (const lang of ['en', 'ar', 'he', 'ur']) {
      const p = await b.newPage();
      await p.setViewport({ width: w, height: 780 });
      await p.evaluateOnNewDocument(l => { try { localStorage.setItem('forge-ui', JSON.stringify({ lang: l, theme: 'dark' })) } catch (e) {} }, lang);
      await p.goto(U, { waitUntil: 'domcontentloaded' });
      await p.waitForSelector('#cxtools', { timeout: 15000 }).catch(() => {});
      await assertSubject(p, { marker: '#cxtools' });
      await new Promise(r => setTimeout(r, 2200));
      const r = await p.evaluate(() => {
        const row = document.getElementById('cxtools');
        const rb = row.getBoundingClientRect();
        // Inside the viewport is not the same as inside the panel: a chip can sit inside the window and still be
        // cut by the row's own padding or a rounded corner. That is the defect a viewport-only check cannot see,
        // so every chip is also measured against the row's content box.
        const cs = getComputedStyle(row);
        const innerL = rb.left + parseFloat(cs.paddingLeft), innerR = rb.right - parseFloat(cs.paddingRight);
        const chips = [...row.querySelectorAll('.chip')].map(c => {
          const k = c.getBoundingClientRect();
          return { t: (c.textContent || '').trim().slice(0, 14), x: Math.round(k.x), right: Math.round(k.right),
            out: (k.right > innerWidth + 0.5 || k.x < -0.5),
            inPanel: (k.left >= innerL - 0.5 && k.right <= innerR + 0.5) };
        });
        // the bars are the first children of the chat column, so the first block of real content is the
        // first child that is neither bar and has height: that is what must start below the toolbar
        const cx = document.getElementById('cx');
        const barBottom = Math.max(...['cxtop', 'cxtools'].map(id => { const e = document.getElementById(id); return e ? e.getBoundingClientRect().bottom : 0; }));
        const content = [...cx.children].find(c => c.id !== 'cxtop' && c.id !== 'cxtools' && c.getBoundingClientRect().height > 24);
        // the header is the same class of defect one row up: every control in it must be fully on screen,
        // and no build number may be readable in it (the stamp belongs in the page metadata)
        const top = document.getElementById('cxtop');
        const hdr = [...top.querySelectorAll('button,.chip,b')].filter(e => getComputedStyle(e).display !== 'none')
          .map(e => { const k = e.getBoundingClientRect();
            return { t: (e.textContent || '').trim().slice(0, 14), x: Math.round(k.x), right: Math.round(k.right),
              out: (k.right > innerWidth + 0.5 || k.x < -0.5) }; });
        const hdrText = (top.innerText || '');
        return { chips, vw: innerWidth, sw: row.scrollWidth, cw: row.clientWidth,
          panel: { l: Math.round(innerL), r: Math.round(innerR) },
          rowBottom: Math.round(barBottom), firstTop: content ? Math.round(content.getBoundingClientRect().top) : null,
          docScroll: document.documentElement.scrollWidth, hdr, hdrText };
      });
      combos++;
      const tag = w + 'px ' + lang;
      chk(r.chips.length >= 6, tag + ': the toolbar has all 6 buttons (' + r.chips.length + ')');
      const out = r.chips.filter(c => c.out);
      checked += r.chips.length; outside += out.length;
      chk(out.length === 0, tag + ': 0 of ' + r.chips.length + ' buttons outside the viewport' + (out.length ? ' - ' + out.map(c => c.t + '@' + c.x).join(', ') : ''));
      const outPanel = r.chips.filter(c => !c.inPanel);
      chk(outPanel.length === 0, tag + ': 0 of ' + r.chips.length + ' buttons past the toolbar\'s own inner edge ' + r.panel.l + '..' + r.panel.r + (outPanel.length ? ' - ' + outPanel.map(c => c.t + '@' + c.x + '..' + c.right).join(', ') : ''));
      chk(r.sw <= r.cw + 1, tag + ': nothing hidden horizontally (scrollWidth ' + r.sw + ' vs ' + r.cw + ')');
      chk(r.docScroll <= r.vw + 1, tag + ': the page does not scroll sideways (' + r.docScroll + ' vs ' + r.vw + ')');
      chk(r.firstTop === null || r.firstTop >= r.rowBottom - 2, tag + ': the first thing in the chat starts below the toolbar (' + r.firstTop + ' vs ' + r.rowBottom + ')');
      const hout = r.hdr.filter(c => c.out);
      chk(hout.length === 0, tag + ': 0 of ' + r.hdr.length + ' header controls outside the viewport' + (hout.length ? ' - ' + hout.map(c => c.t + '@' + c.x).join(', ') : ''));
      chk(!/v\d+/i.test(r.hdrText), tag + ': no build number readable in the header (' + r.hdrText.replace(/\s+/g, ' ').slice(0, 40) + ')');
      await p.close();
    }
  }
  console.log('checked ' + checked + ' buttons across 4 width/language pairs, ' + outside + ' outside the viewport');
  chk(checked >= 24, 'floor: at least 24 button positions checked (' + checked + ')');
  await b.close();
  console.log(fail ? ('toolbar gate failed: ' + fail) : 'toolbar gate passed');
  process.exit(fail ? 1 : 0);
})();
