/* A deploy is invisible if the returning user keeps the old cache. This loads the site in a PERSISTENT profile,
   prints the build label and the service worker cache name, and can be run again after a deploy with the same
   profile to prove the second load is the new build without clearing anything. */
const pup = require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core');
const U = process.argv[2] || 'https://aethonforge.pages.dev/';
const PROFILE = process.argv[3] || '/tmp/forge/profile-returning';
const EXPECT = process.argv[4] || null;
const MARKER = process.argv[5] || null;   /* text that exists only in the new build, if the caller has one */
(async () => {
  const b = await pup.launch({ executablePath: '/usr/bin/google-chrome', userDataDir: PROFILE,
    args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage();
  await p.setViewport({ width: 390, height: 844 });
  await p.goto(U, { waitUntil: 'domcontentloaded' });
  await new Promise(r => setTimeout(r, 5000));
  /* control: plant an old shell in the cache and require this test to reject it */
  if (process.argv.includes('--plant-stale')) {
    await p.evaluate(async () => {
      const names = await caches.keys();
      for (const n of names) { const c = await caches.open(n); await c.put('/', new Response('<html>old shell</html>', { headers: { 'content-type': 'text/html' } })); }
    });
    console.log('planted a stale shell in every cache');
  }
  const st = await p.evaluate(async () => ({
    label: (document.getElementById('cxbld') || {}).textContent || '',
    footer: ((document.getElementById('fgver') || {}).textContent || '').trim(),
    footerVisible: (function () { var f = document.getElementById('fgver'); if (!f) return false;
      var c = getComputedStyle(f); return c.display !== 'none' && c.visibility !== 'hidden' && parseFloat(c.opacity) > 0; })(),
    appChildren: (document.getElementById('cx') || {}).children ? document.getElementById('cx').children.length : 0,
    bodyText: (document.body.innerText || '').slice(0, 4000),
    /* the bytes the cache actually holds for the shell, not just the cache's name */
    cachedBuild: null,
    shellHash: await (async () => {
      try {
        const r = await caches.match('/'); if (!r) return null;
        const txt = await r.clone().text();
        const m = txt.match(/<meta name="build" content="([^"]+)"/);
        window.__cachedBuild = m ? m[1] : null;
        const buf = await r.arrayBuffer();
        const d = await crypto.subtle.digest('SHA-256', buf);
        return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
      } catch (e) { return 'error:' + e.message; }
    })(),
    caches: await caches.keys(),
    controller: !!navigator.serviceWorker.controller,
    regs: (await navigator.serviceWorker.getRegistrations()).length
  })).catch(e => ({ error: String(e.message) }));
  /* the deployed shell, read fresh from the network, to compare against what the cache holds */
  const liveHash = await (async () => {
    const res = await p.evaluate(async (u) => {
      const r = await fetch(u, { cache: 'no-store' });
      const t = await r.text();
      const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
      return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
    }, U).catch(() => null);
    return res;
  })();
  st.liveHash = liveHash;
  st.cachedBuild = await p.evaluate(() => window.__cachedBuild).catch(() => null);
  await b.close();
  console.log(JSON.stringify({ label: st.label, caches: st.caches, cachedBuild: st.cachedBuild, shellHash: st.shellHash, liveHash }));
  if (st.error) { console.log('FAIL could not read the page: ' + st.error); process.exit(1); }
  if (!EXPECT) { console.log('warmed the profile; run again with an expected build to check the returning user'); return; }
  const bad = [];
  if ((st.label || '').indexOf(EXPECT) < 0) bad.push('build label is "' + st.label + '"');
  if (!st.caches.some(c => c.indexOf(EXPECT) >= 0)) bad.push('no cache named ' + EXPECT + ': ' + JSON.stringify(st.caches));
  /* visible content, not just metadata: a cache that moved while the page served stale bytes would pass the two
     checks above, so the footer must actually render the new build, and the app must have rendered at all. */
  if (!st.footerVisible) bad.push('the build footer is not visible on the page');
  if ((st.footer || '').indexOf(EXPECT) < 0) bad.push('the visible footer reads "' + st.footer + '"');
  if (st.appChildren < 1) bad.push('the app root rendered no children');
  if (MARKER && (st.bodyText || '').indexOf(MARKER) < 0) bad.push('the marker "' + MARKER + '" is not on the page');
  /* a cache whose name moved while holding the old shell passes every check above */
  if (!st.cachedBuild) bad.push('the cached shell carries no build stamp');
  else if (st.cachedBuild !== 'forge-' + EXPECT) bad.push('the cached shell says ' + st.cachedBuild + ', expected forge-' + EXPECT);
  if (!st.shellHash) bad.push('the cache holds no shell for /');
  else if (st.shellHash.indexOf('error:') === 0) bad.push('could not read the cached shell: ' + st.shellHash);
  else if (!st.liveHash) bad.push('could not read the deployed shell to compare against');
  else if (st.shellHash !== st.liveHash) bad.push('the cached shell is not the deployed one (' + st.shellHash.slice(0, 12) + ' vs ' + st.liveHash.slice(0, 12) + ')');
  console.log(bad.length ? 'FAIL returning user is not on ' + EXPECT + ': ' + bad.join(' ; ')
    : 'PASS returning user is on ' + EXPECT + ': label, cache, visible footer and rendered app all new');
  process.exit(bad.length ? 1 : 0);
})();
