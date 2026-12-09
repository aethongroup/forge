/* Floating WhatsApp gate: the button must appear only when it can point somewhere real, must carry the number the
   site actually has, and must reach the page a visitor loads - not just the string helper. */
const pup = require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core');
const { assertSubject } = require('./lib/subject.js');
const U = process.argv[2] || process.env.BASE || 'http://127.0.0.1:8099/';
const PHONE = '+20 106 058 2201';
(async () => {
  const b = await pup.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 390, height: 844 });
  await p.goto(U, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#cx', { timeout: 15000 }).catch(() => {});
  await assertSubject(p, { marker: '#cx' });
  await new Promise(r => setTimeout(r, 2000));
  let fail = 0;
  const chk = (ok, m) => { if (ok) console.log('PASS ' + m); else { console.log('FAIL ' + m); fail++; } };

  const api = await p.evaluate(() => !!(window.__forgeWab && window.__forgeWab.inject));
  chk(api, 'the page exposes the WhatsApp injector');
  if (!api) { await b.close(); process.exit(1); }

  const r = await p.evaluate((phone) => {
    const mk = (wab, contact) => {
      window.site = { name: 'Nile Cafe', kind: 'site', pages: [{ t: 'Home', secs: [] }], contact: contact, wab: wab };
      return window.pageHtml(window.site, 0, false);
    };
    const on = mk(true, phone), off = mk(false, phone), none = mk(true, ''), short = mk(true, '12345');
    const count = (h, s) => (h.match(new RegExp(s, 'g')) || []).length;
    return {
      onFwa: count(on, "class='fwa'"), offFwa: count(off, "class='fwa'"),
      noneFwa: count(none, "class='fwa'"), shortFwa: count(short, "class='fwa'"),
      href: (on.match(/href='(https:\/\/wa\.me\/[0-9]+)'/) || [])[1] || '',
      target: /target='_blank'/.test(on), rel: /rel='noopener'/.test(on),
      label: /aria-label='[^']+'/.test(on),
      beforeBody: on.lastIndexOf("class='fwa'") < on.lastIndexOf('</body>') && on.lastIndexOf("class='fwa'") > 0,
      titleKept: /Nile Cafe/.test(on)
    };
  }, PHONE);

  chk(r.onFwa === 1, 'a site with the button on gets exactly one floating button (found: ' + r.onFwa + ')');
  chk(r.href === 'https://wa.me/201060582201', 'it points at the number the site actually has: ' + r.href);
  chk(r.target && r.rel && r.label, 'it opens in a new tab, with rel noopener and an accessible name');
  chk(r.beforeBody, 'it is injected before the closing body tag, inside the document');
  chk(r.titleKept, 'the page content is still there around it');
  chk(r.offFwa === 0, 'with the button off the page has none (found: ' + r.offFwa + ')');
  chk(r.noneFwa === 0 && r.shortFwa === 0, 'with no usable number it refuses to draw a dead button (none: ' + r.noneFwa + ', short: ' + r.shortFwa + ')');

  /* the toggle: refuses to switch on without a number, and reaches the real preview when it can */
  const tog = await p.evaluate((phone) => {
    const b = document.getElementById('wabt');
    if (!b) return { error: 'no toggle' };
    window.site = { name: 'Nile Cafe', kind: 'site', pages: [{ t: 'Home', secs: [] }], contact: '', wab: false };
    b.click();
    const refused = window.site.wab === false;
    window.site.contact = phone;
    b.click();
    return { refused, on: window.site.wab === true, pressed: b.getAttribute('aria-pressed') };
  }, PHONE);
  chk(tog.refused === true, 'the toggle refuses to switch on with no phone number: ' + JSON.stringify(tog));
  chk(tog.on === true && tog.pressed === 'true', 'with a number it switches on and says so: ' + JSON.stringify(tog));

  /* The preview iframe cannot be driven from outside (its state lives inside the app), so this proves the two paths
     a person actually receives: the builder's own output, and the files that get exported or zipped. */
  const ex = await p.evaluate((phone) => {
    window.site = { name: 'Nile Cafe', kind: 'site', lang: 'en', pages: [{ t: 'Home', secs: [{ type: 'hero', d: { title: 'Hi', text: 'x', cta: null } }] }], contact: phone, wab: true };
    const files = window.siteFiles(window.site);
    const html = files.filter(f => /\.html$/i.test(f.path));
    const first = html[0] || { content: '' };
    const h = String(first.content || '');
    return { n: html.length, path: first.path, fwa: (h.match(/class='fwa'/g) || []).length, href: (h.match(/href='(https:\/\/wa\.me\/[0-9]+)'/) || [])[1] || '', hasBody: h.indexOf('</body>') > 0 };
  }, PHONE);
  chk(ex.n > 0 && ex.fwa === 1 && ex.href === 'https://wa.me/201060582201' && ex.hasBody,
    'the file a person downloads carries the button exactly once: ' + JSON.stringify(ex));

  await b.close();
  if (fail) { console.log('wab gate failed'); process.exit(1); }
  console.log('wab gate passed');
})();
