/* Journey gate, the part a person actually clicks: publish from the panel, then take the store down
   from the panel, and prove a stale key cannot.

   This gate talks to the live publish worker, because the worker only accepts the real origin and a
   fake would prove nothing about the path a customer's store takes. It therefore runs on demand, not
   inside ship.sh, and it always deletes the store it created - a run that cannot delete leaves a page
   up, which is exactly the failure this gate exists to catch.

   The two assertions, both driven by clicks:
     1. publish from #pubb, the link answers 200;
     2. with a stale key in the browser's key map, Unpublish is refused and the link still answers 200;
     3. with the real key, Unpublish succeeds and the link answers 404.
   Step 2 is the one that matters: if a wrong key can delete a store, the gate is decoration.

   Run: PPT=<puppeteer-core> node tests/check-journey-publish.js [origin]
   Exit 0 = all three held and the store is gone; 1 = a step failed; 2 = could not publish; 3 = the store may still be up. */
const path = require('path');
const fs = require('fs');
/* Evidence never goes to an absolute path: a runner has no /downloads, and a gate that dies writing its
   screenshot is a gate that leaves a live page behind. Default is tests/.evidence, created if missing. */
const EV = process.env.EVIDENCE_DIR || path.join(__dirname, '.evidence');
fs.mkdirSync(EV, { recursive: true });
const shot = async (pg, name) => {
  try { await pg.screenshot({ path: path.join(EV, name) }); }
  catch (e) { console.log('EVIDENCE FAILED ' + name + ': ' + (e && e.message)); process.exit(4); }
};
/* The store this run publishes, on disk, before anything can fail. If the process dies mid-gate the
   workflow's always-step reads this file and takes the store down. A key that exists only in a dead
   runner's localStorage is a page nobody can delete. */
const SPILL = path.join(EV, 'published.jsonl');
const spill = (gate, id, key) => { try { fs.appendFileSync(SPILL, JSON.stringify({ gate, id, key, at: new Date().toISOString() }) + '\n'); } catch (e) { console.log('SPILL FAILED: ' + (e && e.message)); } };
/* Exit codes, one per cause, so a workflow can say what happened instead of guessing:
   0 pass  1 an assertion failed  2 could not publish  3 could not delete (a page may still be up)
   4 evidence could not be written  5 unexpected error */
const pup = require(process.env.PPT || '/tmp/forge/t/node_modules/puppeteer-core');
const LIVE = process.argv[2] || 'https://aethonforge.pages.dev/';
const NAME = 'قهوة النيل (test)';
const K_KEYS = 'forge-pub-keys';
const fail = [];
const chk = (ok, m) => { console.log((ok ? 'PASS ' : 'FAIL ') + m); if (!ok) fail.push(m); };
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const b = await pup.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'], headless: 'new' });
  const p = await b.newPage();
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await p.evaluateOnNewDocument(() => { try { localStorage.clear(); localStorage.setItem('forge-tl', 'ar'); localStorage.setItem('forge-ui', JSON.stringify({ lang: 'ar', th: 'dark' })); } catch (e) {} });
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(LIVE, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await p.waitForSelector('#cx', { timeout: 20000 }).catch(() => {});
  await wait(2500);

  const ready = await p.evaluate((nm) => {
    window.site = { name: nm, kind: 'site', lang: 'ar', mode: 'store', currency: 'EGP', contact: '+20 106 058 2201',
      pages: [{ t: 'الرئيسية', secs: [] }], products: [{ id: 'p1', name: 'إسبريسو', price: 45, desc: 'قهوة مركزة' }] };
    try { draw(); } catch (e) {}
    return { publishButton: !!document.getElementById('pubb'), toolbar: !!document.getElementById('tbpb') };
  }, NAME);
  chk(ready.publishButton || ready.toolbar, 'the panel carries a publish control: ' + JSON.stringify(ready));
  if (!ready.publishButton && !ready.toolbar) { await b.close(); process.exit(2); }

  await p.evaluate(() => (document.getElementById('pubb') || document.getElementById('tbpb')).click());
  let pub = null;
  for (let i = 0; i < 30; i++) {
    await wait(1000);
    pub = await p.evaluate((K) => {
      let keys = {}; try { keys = JSON.parse(localStorage.getItem(K) || '{}'); } catch (e) {}
      return { id: (window.site && site.pubId) || '', key: (window.site && site.pubId && keys[site.pubId]) || '', text: document.body.textContent.slice(-300) };
    }, K_KEYS);
    if (pub.id && pub.key) break;
  }
  chk(!!pub.id && !!pub.key, 'clicking publish stores a site id and a key: id=' + pub.id);
  if (!pub.id) { await b.close(); process.exit(2); }
  spill('journey-publish', pub.id, pub.key);
  const url = 'https://forge-publish.aethongroup.workers.dev/s/' + pub.id + '/';
  await shot(p, 'gate-publish-01-published.png');

  const up = await fetch(url).then(r => r.status).catch(() => 0);
  chk(up === 200, 'the published link answers 200: ' + url + ' -> ' + up);

  /* 1. a stale key must not be able to take the store down */
  await p.evaluate((K) => {
    const keys = JSON.parse(localStorage.getItem(K) || '{}');
    for (const id of Object.keys(keys)) keys[id] = '00000000000000000000000000000000';
    localStorage.setItem(K, JSON.stringify(keys));
  }, K_KEYS);
  const staleCard = await p.evaluate(() => {
    const ob = document.querySelector('#ovst .ob'); const row = document.getElementById('pubrowb');
    if (row) row.click();
    const unp = [...document.querySelectorAll('button')].find(x => /الغي النشر|^Unpublish$/.test(x.textContent.trim()));
    if (unp) unp.click();
    const yes = [...document.querySelectorAll('button')].find(x => /أيوه، شيله|Yes, take it down/.test(x.textContent.trim()));
    if (yes) yes.click();
    return { opened: !!unp, confirmed: !!yes };
  });
  chk(staleCard.opened && staleCard.confirmed, 'the panel offers Unpublish and a confirm step: ' + JSON.stringify(staleCard));
  await wait(2500);
  const afterStale = await fetch(url).then(r => r.status).catch(() => 0);
  const stillThere = await p.evaluate((K) => {
    let keys = {}; try { keys = JSON.parse(localStorage.getItem(K) || '{}'); } catch (e) {}
    return { id: (window.site && site.pubId) || '', text: document.body.textContent.slice(-200) };
  }, K_KEYS);
  chk(afterStale === 200, 'a stale key is refused and the store still answers 200 (got ' + afterStale + ')');
  chk(!!stillThere.id, 'and the app keeps the site id, because nothing was deleted');
  await shot(p, 'gate-publish-02-stale-key-refused.png');

  /* 2. the real key takes it down */
  await p.evaluate((K, id, key) => {
    const keys = JSON.parse(localStorage.getItem(K) || '{}');
    keys[id] = key;
    localStorage.setItem(K, JSON.stringify(keys));
  }, K_KEYS, pub.id, pub.key);
  await p.evaluate(() => {
    const row = document.getElementById('pubrowb');
    if (row) row.click();
    const unp = [...document.querySelectorAll('button')].find(x => /الغي النشر|^Unpublish$/.test(x.textContent.trim()));
    if (unp) unp.click();
    const yes = [...document.querySelectorAll('button')].find(x => /أيوه، شيله|Yes, take it down/.test(x.textContent.trim()));
    if (yes) yes.click();
  });
  await wait(2500);
  const gone = await fetch(url).then(r => r.status).catch(() => 0);
  const cleared = await p.evaluate(() => ({ id: (window.site && site.pubId) || '' }));
  chk(gone === 404, 'the real key takes the store down and the link answers 404 (got ' + gone + ')');
  chk(!cleared.id, 'and the app forgets the publish id');
  await shot(p, 'gate-publish-03-unpublished.png');

  chk(errs.length === 0, 'no page errors (' + errs.length + ')');
  await b.close();
  const left = gone === 404 && !cleared.id;
  if (!left) {
    console.log('LEFT BEHIND: ' + url + ' - delete it by hand before anything else');
    process.exit(3);
  }
  console.log(fail.length ? 'PUBLISH JOURNEY FAILED: ' + fail.length + ' step(s)' : 'publish journey passed: publish, stale key refused, real key removes the store');
  process.exit(fail.length ? 1 : 0);
})().catch(e => { console.log('PUBLISH JOURNEY ERROR ' + (e && e.message)); process.exit(5); });
