/* Opening-screen dispatch gate. The rule (2026-12-07, from the REDLINE fault): the page itself must send
   the up-report. A test that hands the overlay a report proves nothing about the page, and that is exactly
   how REDLINE's mark sat out the 8 s backstop on every visit with a green suite.

   So this gate injects nothing. It loads the real page and asserts the report arrives from the page's own
   code, then it loads a copy whose dispatch has been removed and asserts that copy sits to the backstop.
   If the second case ever hides early, the gate is not measuring the dispatch and it fails. */
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'public');
const T = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

const REAL = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
/* the dispatch statement, exactly as the page writes it */
const DISPATCH = 'window.__forgePainted=1';
if (REAL.split(DISPATCH).length - 1 < 1) {
  console.log('FAIL the page has no up-report statement (' + DISPATCH + ')');
  process.exit(1);
}
/* the call site: something must actually run the report, not just define the function */
const CALLSITE = 'setInterval(function(){n++;if(mark()||n>240)';
if (REAL.indexOf(CALLSITE) < 0) {
  console.log('FAIL the report is defined but never called (no timer call site)');
  process.exit(1);
}
/* the mutated copy: same page, one character of the report moved so the overlay never hears it */
const BROKEN = REAL.replace(DISPATCH, 'window.__forgePainted_BROKEN=1');
if (BROKEN === REAL) { console.log('FAIL could not build the broken copy'); process.exit(1); }

const srv = http.createServer((q, r) => {
  const u = q.url.split('?')[0];
  if (u.startsWith('/api/')) { r.statusCode = 503; return r.end(); }
  if (u === '/' || u === '/index.html') { r.setHeader('content-type', 'text/html'); return r.end(process.env.__BROKEN ? BROKEN : REAL); }
  if (u === '/index-broken.html') { r.setHeader('content-type', 'text/html'); return r.end(BROKEN); }
  try {
    const f = path.join(ROOT, u);
    r.setHeader('content-type', T[path.extname(f)] || 'text/plain');
    r.end(fs.readFileSync(f));
  } catch (e) { r.statusCode = 404; r.end(); }
});

let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS' : 'FAIL') + ' ' + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const pup = require(process.env.PPT || '/tmp/forge/t/node_modules/puppeteer-core');
  const b = await pup.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });

  /* sample the overlay and the page's own flag; nothing is defined or written by this test */
  async function run(url, ms) {
    const pg = await b.newPage();
    await pg.setViewport({ width: 390, height: 844 });
    await pg.evaluateOnNewDocument(() => {
      window.__S = [];
      const t0 = performance.now();
      setInterval(() => {
        const r = document.getElementById('forgeopen');
        const ov = r ? parseFloat(getComputedStyle(r).opacity) || 0 : 0;
        window.__S.push([Math.round(performance.now() - t0), r ? 1 : 0, +ov.toFixed(2), window.__forgePainted ? 1 : 0]);
      }, 20);
    });
    await pg.goto(url, { waitUntil: 'domcontentloaded' });
    await wait(ms);
    const s = await pg.evaluate(() => window.__S || []);
    await pg.close();
    const up = s.find(x => x[1] === 1 && x[2] > 0.05);
    const paint = s.find(x => x[3] === 1);
    const gone = up ? s.slice(s.indexOf(up)).find(x => x[1] === 0 || x[2] <= 0.05) : undefined;
    return { up: up ? up[0] : null, paint: paint ? paint[0] : null, gone: gone ? gone[0] : null };
  }

  /* A. the real page: the report must come from the page itself, and the mark must not wait for the backstop */
  const A = await run('http://localhost:' + port + '/', 4200);
  ok(A.paint !== null, 'real page: the page set its own up-report (' + (A.paint === null ? 'never' : A.paint + ' ms') + ')');
  ok(A.up !== null, 'real page: the mark was on screen (' + (A.up === null ? 'never' : A.up + ' ms') + ')');
  ok(A.gone !== null && A.gone < 4000, 'real page: the mark hid on the page report, not the 8 s backstop (' + (A.gone === null ? 'never' : A.gone + ' ms') + ')');
  ok(A.paint !== null && A.gone !== null && A.paint < A.gone, 'real page: the report came before the hide (' + A.paint + ' ms < ' + A.gone + ' ms)');

  /* B. the same page with the dispatch removed: it must sit to the backstop. This is the case REDLINE had. */
  const B = await run('http://localhost:' + port + '/index-broken.html', 9200);
  ok(B.paint === null, 'no dispatch: the page never reported (report: ' + (B.paint === null ? 'none' : B.paint + ' ms') + ')');
  ok(B.up !== null && B.gone !== null && B.gone > 6000, 'no dispatch: the mark was stuck until the backstop (' + (B.gone === null ? 'never hid' : B.gone + ' ms') + ')');
  ok(B.gone !== null && B.gone <= 8800, 'no dispatch: the 8 s backstop still removed it (' + (B.gone === null ? 'never' : B.gone + ' ms') + ')');

  await b.close(); srv.close();
  console.log(fails ? ('OPEN DISPATCH GATE FAILED: ' + fails) : 'opening dispatch gate passed');
  process.exit(fails ? 1 : 0);
})();
