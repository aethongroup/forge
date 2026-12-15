/* Device access card. Two rules:
   1. The card lists only what the app implements. A row asking for a capability with no code behind it is
      what got REDLINE blocked by Play Protect, so every row's key must have a call site in the source, and
      the seven native rows that used to sit here (All files, Contacts, Notification access, Display over
      other apps, Battery optimisation, Usage access, Default home app) must stay gone.
   2. The rows that remain show real states in EN and AR, and Allow really calls the browser. */
const puppeteer = require(process.env.PPT || 'puppeteer-core'), http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', 'public');
const mt = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const src = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sleep = t => new Promise(r => setTimeout(r, t));
let bad = 0; const ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) bad++; };

/* the implementation behind each row, by the call the app actually makes */
const IMPL = {
  clipboard: 'navigator.clipboard',
  storage: 'navigator.storage'
};
// 2026-12-15: camera, microphone, notifications and location left the card with the permissions they asked
// for, because nothing in the app opens a camera, records audio, posts a notification or reads position. They
// are in GONE beside the seven native rows, so a row coming back without a feature fails this check.
const GONE = ['allfiles', 'contacts', 'notifaccess', 'overlay', 'battery', 'usage', 'home',
              'camera', 'microphone', 'notifications', 'location'];

for (const k of Object.keys(IMPL)) ok(src.indexOf(IMPL[k]) >= 0, 'implementation exists for ' + k + ' (' + IMPL[k] + ')');
for (const k of GONE) ok(src.indexOf('{k:"' + k + '"') < 0, 'no row asks for ' + k + ' (it had no implementation)');
ok((src.match(/nat:1/g) || []).length === 0, 'no native-only rows left in the card');

const srv = http.createServer((q, r) => {
  const u = q.url.split('?')[0];
  if (u.startsWith('/api/')) { r.statusCode = 503; return r.end('{}'); }
  try { r.setHeader('content-type', mt[path.extname(u === '/' ? 'index.html' : u)] || 'text/plain'); r.end(fs.readFileSync(root + (u === '/' ? '/index.html' : u))); }
  catch (e) { r.statusCode = 404; r.end(); }
}).listen(0);

(async () => {
  const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  for (const [lang, th] of [['en', 'dark'], ['ar', 'light']]) {
    const c = await b.createBrowserContext(); const pg = await c.newPage();
    await pg.setViewport({ width: 576, height: 1000 });
    const errs = []; pg.on('pageerror', e => errs.push(String(e).slice(0, 100)));
    await pg.evaluateOnNewDocument((l, t) => { try { localStorage.setItem('forge-ui', JSON.stringify({ lang: l, th: t })) } catch (e) {} }, lang, th);
    await pg.goto('http://localhost:' + srv.address().port + '/'); await sleep(1500);
    /* the subject must be in front before any pixel is measured or any file is written */
    await require('./lib/subject.js').assertSubject(pg, { marker: '#cx' });
    await pg.evaluate(() => document.querySelector('#cxset').click()); await sleep(700);
    const rows = await pg.evaluate(() => [...document.querySelectorAll('.drow')].map(r => r.dataset.k + ':' + r.dataset.s));
    console.log(lang, rows.join(' '));
    ok(rows.length === Object.keys(IMPL).length, lang + ': ' + Object.keys(IMPL).length + ' rows (got ' + rows.length + ')');
    const keys = rows.map(r => r.split(':')[0]);
    ok(keys.every(k => IMPL[k]), lang + ': every rendered row has an implementation (' + keys.join(',') + ')');
    ok(!keys.some(k => GONE.indexOf(k) >= 0), lang + ': none of the removed rows came back');
    // The Allow path that used to be proved on the camera row is proved on persistent storage now: pressing
    // Allow must reach the real navigator.storage.persist() and re-read the state, and it must not throw.
    const before = await pg.evaluate(() => document.querySelector('.drow[data-k=storage]').dataset.s);
    const bt = await pg.evaluate(() => { const b = document.querySelector('.drow[data-k=storage] button'); if (b) { b.click(); return true } return false });
    await sleep(900);
    const after = await pg.evaluate(() => document.querySelector('.drow[data-k=storage]').dataset.s);
    ok(['on', 'off'].includes(after), lang + ': storage reads a real state after the Allow path (' + before + ' -> ' + after + (bt ? ', asked' : ', no button: already decided') + ')');
    const sc = await pg.evaluate(() => { const o = document.querySelector('#ovst .ob'); o.scrollTop = 1e6; return o.scrollTop + o.clientHeight >= o.scrollHeight - 2 });
    ok(sc, lang + ': settings scrolls to end');
    ok(!(await pg.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), lang + ': no overflow');
    await pg.screenshot({ path: '/tmp/perm_' + lang + '.png' });
    ok(errs.length === 0, lang + ': no JS errors ' + errs.join('|'));
    await c.close();
  }
  await b.close(); srv.close();
  console.log(bad ? 'FAILED: ' + bad : 'PERMS CHECK PASSED');
  process.exit(bad ? 1 : 0);
})();
