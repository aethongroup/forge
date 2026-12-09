/* Can the cover leave when NO frame is ever delivered? rAF is starved by definition while the main thread
   is busy, which is the condition the cover exists to survive, so a removal path that waits on rAF hangs
   exactly when it matters. Here rAF is stubbed to never fire; the cover must still report and hide.
   A frame capture cannot prove this - a capture always has frames flowing. */
const pup = require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core');
const U = process.argv[2] || process.env.BASE || 'https://aethonforge.pages.dev/';
(async () => {
  const b = await pup.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-features=Translate'], headless: 'new' });
  const p = await b.newPage();
  await p.setViewport({ width: 390, height: 844 });
  await p.evaluateOnNewDocument(() => {
    window.__rafCalls = 0;
    window.requestAnimationFrame = function () { window.__rafCalls++; return 0; };
    window.__log = [];
    const tick = () => {
      const ov = document.getElementById('forgeopen');
      window.__log.push({ t: Math.round(performance.now()), ov: !!ov, op: ov ? parseFloat(getComputedStyle(ov).opacity) : 0,
        painted: !!window.__forgePainted });
    };
    setInterval(tick, 60); tick();
  });
  await p.goto(U, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await new Promise(r => setTimeout(r, 12000));
  const log = await p.evaluate(() => window.__log);
  const rafCalls = await p.evaluate(() => window.__rafCalls);
  await b.close();
  const firstOv = log.findIndex(r => r.ov);
  const gone = firstOv >= 0 ? log.slice(firstOv).find(r => !r.ov) : null;
  const last = log[log.length - 1];
  const paintedAt = (log.find(r => r.painted) || {}).t;
  console.log('rAF callbacks delivered: 0 of ' + rafCalls + ' requested (stubbed, none fire)');
  console.log('app reported paint at: ' + (paintedAt ? paintedAt + 'ms' : 'never'));
  console.log('cover gone at: ' + (gone ? gone.t + 'ms' : 'NEVER'));
  let fail = 0;
  if (firstOv < 0) { console.log('FAIL the cover never appeared, so the starved case was not exercised'); fail++; }
  else if (!gone) { console.log('FAIL the cover never left with rAF starved: its removal path waits on frames'); fail++; }
  else if (gone.t > 9000) { console.log('FAIL the cover sat on the 8s backstop (' + gone.t + 'ms) instead of leaving on its own report'); fail++; }
  else console.log('PASS the cover left at ' + gone.t + 'ms with no frame ever delivered');
  if (!paintedAt) { console.log('FAIL the app never reported paint, so nothing was handed over'); fail++; }
  if (fail) { console.log('raf-starve gate failed'); process.exit(1); }
  console.log('raf-starve gate passed');
})();
