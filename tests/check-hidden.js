/* [hidden] must actually hide, in both directions.
   [hidden] is only a browser default: any class rule or inline display beats it, so an element marked hidden can
   be laid out, focusable and invisible. Nur shipped an update banner like that on 2026-12-11 - a 188x122 box
   above the viewport with two live buttons in it. FORGE renders nothing hidden today, which is exactly why this
   has to be a rule rather than an observation.
   Both directions are checked because a rule that hides everything is not a fix either: forced hidden must
   render nothing, and un-hiding must show the element again.
   Exit codes: 0 = both directions hold, 1 = one of them does not, 78 = no browser, so nothing was measured. */
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = process.env.HIDDEN_ROOT || path.join(__dirname, '..', 'public');
const T = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; if (u.startsWith('/api/')) { r.statusCode = 503; return r.end(); }
  try { const f = path.join(ROOT, u === '/' ? 'index.html' : u); r.setHeader('content-type', T[path.extname(f)] || 'text/plain'); r.end(fs.readFileSync(f)); } catch (e) { r.statusCode = 404; r.end(); } });
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  let pup;
  try { pup = require(process.env.PPT || '/tmp/forge/t/node_modules/puppeteer-core'); }
  catch (e) { console.log('NOT MEASURED: no browser driver at ' + (process.env.PPT || '/tmp/forge/t/node_modules/puppeteer-core') + ', so nothing about [hidden] was measured.'); process.exit(78); }
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port + '/';
  let b;
  try { b = await pup.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' }); }
  catch (e) { console.log('NOT MEASURED: the browser would not start (' + e.message + ')'); process.exit(78); }
  const page = await b.newPage();
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  const r = await page.evaluate(() => {
    const d = document.createElement('div');
    d.id = 'hidden-probe';
    /* inline display, which is the strongest thing a page can put on an element - the case a plain [hidden]
       default loses to, and the case a class rule loses to as well. */
    d.style.cssText = 'display:flex;width:100px;height:100px';
    d.hidden = true;
    document.body.appendChild(d);
    const forced = getComputedStyle(d).display;
    const forcedBox = d.getBoundingClientRect();
    d.hidden = false;
    const shown = getComputedStyle(d).display;
    const shownBox = d.getBoundingClientRect();
    d.remove();
    return { forced, forcedW: forcedBox.width, forcedH: forcedBox.height, shown, shownW: shownBox.width, shownH: shownBox.height };
  });
  ok(r.forced === 'none', `forced hidden computes display:none (got ${r.forced})`);
  ok(r.forcedW === 0 && r.forcedH === 0, `forced hidden occupies no space (${r.forcedW}x${r.forcedH})`);
  ok(r.shown === 'flex', `un-hidden computes display:flex again (got ${r.shown})`);
  ok(r.shownW === 100 && r.shownH === 100, `un-hidden occupies its box (${r.shownW}x${r.shownH})`);
  await b.close(); srv.close();
  console.log(fails === 0 ? 'PASS [hidden] hides, and un-hiding still shows' : `${fails} assertion(s) failed`);
  process.exit(fails === 0 ? 0 : 1);
})();
