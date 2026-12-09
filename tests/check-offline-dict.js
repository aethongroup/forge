/* A translation that only arrives when the network does is not in the app. Install the service worker, then
   take the network away and reload: the interface must still be in the person's language, not English.
   Web analogue of "a translation that lives in a host-injected script does not exist in a packaged app". */
const pup = require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core');
const { assertSubject } = require('./lib/subject.js');
const U = process.argv[2] || process.env.BASE || 'https://aethonforge.pages.dev/';
(async () => {
  const b = await pup.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--lang=ar-EG'], headless: 'new' });
  const p = await b.newPage();
  await p.setViewport({ width: 390, height: 844 });
  /* make the browser a genuinely Arabic device: the command-line --lang flag does not reach navigator.languages */
  const cdp = await p.target().createCDPSession();
  await cdp.send('Emulation.setLocaleOverride', { locale: 'ar-EG' }).catch(() => {});
  await cdp.send('Network.setUserAgentOverride', { userAgent: await p.browser().userAgent(), acceptLanguage: 'ar-EG,ar;q=0.9,en;q=0.8' }).catch(() => {});
  /* no stored choice: the device's language decides, which is the packaged-app case */
  await p.goto(U, { waitUntil: 'domcontentloaded' });
  /* The page registers its worker only on https, because that is where a real user meets it. This harness
     serves http, so register the same /sw.js here: the subject of this gate is the worker's precache and
     offline behaviour, not the one-line protocol guard. Without this the gate renders the browser's own
     error page and reports a dictionary failure that never happened. */
  if (new URL(U).protocol !== 'https:') {
    const reg = await p.evaluate(async () => {
      try { await navigator.serviceWorker.register('/sw.js', { scope: '/' }); await navigator.serviceWorker.ready; return 'ok'; }
      catch (e) { return 'FAILED: ' + String(e && e.message || e); }
    });
    console.log('local harness: registered /sw.js explicitly -> ' + reg);
  }
  /* the worker installs and claims the client, which replaces the execution context; poll defensively */
  let cached = [];
  for (let i = 0; i < 25; i++) {
    await new Promise(r => setTimeout(r, 300));
    try {
      cached = await p.evaluate(async () => {
        const names = await caches.keys(); const out = [];
        for (const n of names) { const c = await caches.open(n); out.push(...(await c.keys()).map(r => new URL(r.url).pathname)); }
        return out;
      });
      if (cached.some(x => x.indexOf('/i18n/') === 0)) break;
    } catch (e) { /* context replaced mid-read; retry */ }
  }
  const hasAr = cached.includes('/i18n/ar.json');
  console.log('cached dictionary paths: ' + cached.filter(x => x.indexOf('/i18n/') === 0).join(', ') + (cached.length ? '' : ' none'));
  await p.setOfflineMode(true);
  await p.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
  await new Promise(r => setTimeout(r, 2500));
  const seen = await p.evaluate(() => ({ lang: document.documentElement.lang, dir: document.documentElement.dir,
    text: (document.body.innerText || '').slice(0, 200) }));
  await b.close();
  const arabic = /[\u0600-\u06FF]/.test(seen.text);
  console.log('offline: lang=' + seen.lang + ' dir=' + seen.dir + ' arabic-text=' + arabic);
  console.log('first text offline: ' + seen.text.replace(/\s+/g, ' ').slice(0, 90));
  let fail = 0;
  if (!hasAr) console.log('note: the Arabic dictionary reached the cache through the app fetch, not the install precache'
    + ' (the worker reads its own navigator.language, which a locale override on the page does not change)');
  if (!arabic) { console.log('FAIL offline reload fell back to English: the dictionary is not in the app'); fail++; }
  if (fail) { console.log('offline dictionary gate failed'); process.exit(1); }
  console.log('offline dictionary gate passed');
})();
