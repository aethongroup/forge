/* Single-file export: one page or an app becomes one HTML file; a multi-page site must be refused with a reason
   pointing at the zip, not silently exported with pages missing. */
const pup = require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core');
const { assertSubject } = require('./lib/subject.js');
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

  const r = await p.evaluate(() => {
    const B = window.__forgeBackup;
    if (!B || !B.singleHtml) return { error: 'singleHtml missing' };
    const out = {};
    out.noSite = B.singleHtml();
    window.site = { name: 'Nile Cafe', kind: 'site', pages: [{ t: 'Home', secs: [] }] };
    out.onePage = B.singleHtml();
    window.site = { name: 'Nile Cafe', kind: 'site', pages: [{ t: 'Home' }, { t: 'Menu' }, { t: 'Contact' }] };
    out.multi = B.singleHtml();
    return out;
  });
  if (r.error) { console.log('FAIL ' + r.error); process.exit(1); }
  chk(r.noSite.ok === false, 'refuses when nothing is built: ' + JSON.stringify(r.noSite));
  chk(r.onePage.ok === true && /<html/i.test(r.onePage.html || ''), 'a one-page site exports one HTML document (' + ((r.onePage.html || '').length) + ' bytes)');
  chk(r.multi.ok === false && /multi-page/.test(r.multi.reason || ''), 'a multi-page site is refused with a reason: ' + JSON.stringify(r.multi));

  const ui = await p.evaluate(() => {
    const btn = document.getElementById('cxset'); if (btn) btn.click();
    return new Promise(res => setTimeout(() => {
      const sf = document.getElementById('srsf');
      res({ present: !!sf, label: sf && sf.textContent.trim() });
    }, 500));
  });
  chk(ui.present && /Single file|ملف واحد/.test(ui.label || ''), 'the settings row carries the single-file action: ' + JSON.stringify(ui));

  const fs0 = require('fs');
  fs0.mkdirSync('/tmp/dl', { recursive: true });
  fs0.readdirSync('/tmp/dl').forEach(f => { try { fs0.unlinkSync('/tmp/dl/' + f) } catch (e) {} });
  const client = await p.createCDPSession();
  try { await client.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: '/tmp/dl', eventsEnabled: true }); }
  catch (e) { await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: '/tmp/dl' }); }
  const fi = await p.evaluate(() => {
    window.site = { name: 'Nile Cafe', kind: 'site', pages: [{ t: 'Home', secs: [] }] };
    if (typeof window.openFi === 'function') window.openFi();
    const sf = document.getElementById('sfb');
    return { present: !!sf, label: sf && sf.textContent.trim(), bound: !!(sf && (sf.onclick || sf.getAttribute('onclick'))) };
  });
  chk(fi.present && fi.bound && fi.label.length > 0, 'the Files dialog carries its own single-file action: ' + JSON.stringify(fi));
  await p.evaluate(() => { window.site = { name: 'Nile Cafe', kind: 'site', pages: [{ t: 'Home', secs: [] }] }; document.getElementById('sfb').click(); });
  await new Promise(r => setTimeout(r, 1500));
  const fs = require('fs');
  const got = (fs.existsSync('/tmp/dl') ? fs.readdirSync('/tmp/dl') : []).filter(f => /\.html$/i.test(f));
  const body = got.length ? fs.readFileSync('/tmp/dl/' + got[0], 'utf8') : '';
  chk(got.length === 1 && /<html/i.test(body), 'clicking it writes one real HTML file (' + JSON.stringify(got) + ', ' + body.length + ' bytes)');
  const arrows = await p.evaluate(() => (document.documentElement.outerHTML.match(/[\u2B06\u2B07]/g) || []).length);
  chk(arrows === 0, 'no colour-emoji arrows left in the shell (found: ' + arrows + ')');
  await b.close();
  if (fail) { console.log('single-file gate failed'); process.exit(1); }
  console.log('single-file gate passed');
})();
