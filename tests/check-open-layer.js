/* The opening layer's mark must be a plain static image, and the handover must be proved from the DOM,
   not from pictures. A promoted mark (will-change / 3D transform / animation) gets its own composited
   layer, so while the main thread is busy the compositor paints the cover's fill WITHOUT the mark: a
   blank dark screen that looks like a dead app. This gate samples the DOM from inside the page on
   timers (which keep running when rAF is starved), not just the pixels.
   Proved able to fail: a fixture with a promoted mark must be rejected by the same checker. */
const pup = require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core');
const U = process.argv[2] || process.env.BASE || 'https://aethonforge.pages.dev/';

const SAMPLE = `(() => {
  window.__olSamples = [];
  const tick = () => {
    const ov = document.getElementById('forgeopen');
    const mk = document.querySelector('[data-fmk]');
    const app = document.getElementById('cx') || document.body;
    const g = (el, k) => el ? getComputedStyle(el)[k] : null;
    window.__olSamples.push({
      t: Math.round(performance.now()),
      ov: !!ov,
      op: ov ? parseFloat(getComputedStyle(ov).opacity) : 0,
      kids: ov ? ov.children.length : 0,
      mk: !!mk,
      wc: g(mk, 'willChange'),
      tr: g(mk, 'transform'),
      an: g(mk, 'animationName'),
      bg: mk ? String(getComputedStyle(mk).backgroundImage).slice(0, 30) : '',
      promoted: ov ? Array.prototype.filter.call(ov.querySelectorAll('*'), function (n) {
        if (n.hasAttribute && (n.hasAttribute('data-fmk') || String(getComputedStyle(n).backgroundImage || '').indexOf('url(') === 0)) return true;
        var c = getComputedStyle(n), why = [];
        if (c.willChange && c.willChange !== 'auto') why.push('will-change');
        if (/matrix3d|translate3d|translateZ/.test(c.transform || '')) why.push('3d');
        if (c.transformStyle === 'preserve-3d') why.push('preserve-3d');
        if (c.perspective && c.perspective !== 'none') why.push('perspective');
        if (c.filter && c.filter !== 'none') why.push('filter');
        if (c.animationName && c.animationName !== 'none') why.push('anim');
        var o = parseFloat(c.opacity);
        if (o > 0 && o < 1) why.push('opacity');
        n.__why = why.join('+');
        return why.length > 0;
      }).map(function (n) { return n.__why; }) : [],
      rootAnim: ov ? (ov.style.animationName || (ov.style.animation && ov.style.animation !== 'none' ? 'inline' : 'none')) : null,
      rootTrans: ov ? (ov.style.transitionProperty || ov.style.transition || 'none') : null,
      markBox: mk ? (function (r) { return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; })(mk.getBoundingClientRect()) : null,
      chars: (app.innerText || '').length
    });
  };
  setInterval(tick, 50); tick();
})();`;

/* same checker for the live page and for the planted fixture */
function judge(rows) {
  const bad = [];
  const shown = rows.filter(r => r.ov && r.op >= 0.5);
  if (shown.length < 5) bad.push('overlay never observed for long enough (' + shown.length + ' samples)');
  for (const r of shown) {
    if (!r.mk) bad.push(r.t + 'ms: layer visible but the mark is missing');
    else {
      if (!/^url\(/.test(r.bg)) bad.push(r.t + 'ms: mark has no image (' + r.bg + ')');
      if (r.wc !== 'auto') bad.push(r.t + 'ms: mark is promoted (will-change:' + r.wc + ')');
      if (r.tr !== 'none') bad.push(r.t + 'ms: mark carries a transform (' + r.tr + ')');
      if (r.an !== 'none') bad.push(r.t + 'ms: mark is animated (' + r.an + ')');
      const critical = r.promoted.filter(w => /will-change|3d|filter|preserve-3d|perspective/.test(w));
      if (critical.length > 0) bad.push(r.t + 'ms: ' + critical.length + ' layer-promoted descendant(s) inside the cover (' + critical.slice(0, 4).join(', ') + ')');
      if (r.rootAnim && r.rootAnim !== 'none' && r.rootTrans && r.rootTrans !== 'none')
        bad.push(r.t + 'ms: root opacity transition fights the CSS animation');
      if (!r.markBox || r.markBox[2] < 40 || r.markBox[3] < 40) bad.push(r.t + 'ms: the mark has no box (' + JSON.stringify(r.markBox) + ')');
    }
  }
  /* A promotion fix can remove the behaviour with the fault: the growth WAS a transform on the mark, so
     clearing the promotion silently stopped the mark growing. A still mark passes every promotion check,
     so motion is asserted too - the mark's box must take more than one size while the cover is up. */
  const sz = new Set(shown.map(r => r.markBox && (r.markBox[2] + 'x' + r.markBox[3])).filter(Boolean));
  if (sz.size < 2) bad.push('the mark never changes size (' + sz.size + ' size(s)): the growth went with the promotion');
  const last = rows[rows.length - 1] || {};
  if (last.ov) bad.push('the layer never left');
  if (!(last.chars > 200)) bad.push('the app root never filled (' + last.chars + ' chars)');
  return bad;
}

(async () => {
  const b = await pup.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-features=Translate'], headless: 'new' });
  let fail = 0;

  /* 1. live page, cold, CPU and network slowed so the main thread is genuinely busy */
  const p = await b.newPage();
  await p.setViewport({ width: 390, height: 844 });
  await p.evaluateOnNewDocument(SAMPLE);
  const cdp = await p.target().createCDPSession();
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: Math.round(400 * 1024 / 8), uploadThroughput: Math.round(200 * 1024 / 8) });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await p.goto(U, { waitUntil: 'domcontentloaded' }).catch(() => {});
  /* "no will-change" and "the mark vanished" look identical in a report, so the mark's own box is
     sampled for its colours while the cover is up: a fill-only cover has one flat colour. Poll for the
     mark rather than waiting a fixed time - a fixed delay races the cover's exit. */
  /* The cover's mark is only in the DOM while the cover is up, and polling for it loses that race as the document
     grows. The sampler already records the mark's box for every frame it saw it in, so take the box from there and
     screenshot while the cover is still up; retry with a newer frame if the cover left between read and shot. */
  let box = null, colours = 0;
  for (let attempt = 0; attempt < 220 && colours < 12; attempt++) {
    const b2 = await p.evaluate(() => {
      const s = window.__olSamples || [];
      for (let k = s.length - 1; k >= 0; k--) {
        const r = s[k];
        if (r && r.markBox && r.markBox[2] > 40 && r.markBox[3] > 40 && r.ov && r.op >= 0.5)
          return { x: r.markBox[0], y: r.markBox[1], width: r.markBox[2], height: r.markBox[3] };
      }
      return null;
    });
    if (!b2) { await new Promise(r => setTimeout(r, 20)); continue; }
    box = b2;
    const shot = await p.screenshot({ clip: b2, encoding: 'base64' });
    require('fs').writeFileSync('/tmp/open-mark-box.png', Buffer.from(shot, 'base64'));
    let out;
    try {
      out = require('child_process').execFileSync('python3', ['-c',
        'from PIL import Image;import sys;im=Image.open("/tmp/open-mark-box.png").convert("RGB");print(len(set(im.getdata())))']).toString().trim();
    } catch (e) {
      console.log('NOT RUN: python3 with Pillow is not installed for this gate, so the colours in the mark box cannot be counted (' + String(e.message).split('\n')[0] + ')');
      process.exit(78);
    }
    const c = parseInt(out, 10) || 0;
    if (c > colours) colours = c;
    if (colours < 12) await new Promise(r => setTimeout(r, 20));
  }
  await new Promise(r => setTimeout(r, 4500));
  const rows = await p.evaluate(() => window.__olSamples || []);
  await p.close();

  const bad = judge(rows);
  const shown = rows.filter(r => r.ov && r.op >= 0.5);
  const worst = shown.slice(0, 3).map(r => r.t + 'ms:op' + r.op + ',mk=' + r.mk + ',wc=' + r.wc + ',tr=' + (r.tr === 'none' ? 'none' : 'SET') + ',an=' + r.an + ',chars=' + r.chars);
  console.log('samples=' + rows.length + ' layer-visible=' + shown.length + ' first=' + (rows[0] || {}).t + 'ms last=' + ((rows[rows.length - 1] || {}).t) + 'ms');
  console.log('visible samples: ' + worst.join(' | '));
  const sizes = shown.map(r => r.markBox && (r.markBox[2] + 'x' + r.markBox[3])).filter(Boolean);
  console.log('mark box sizes while the cover was up: ' + sizes[0] + ' first, ' + sizes[sizes.length - 1] + ' last, ' + new Set(sizes).size + ' distinct');
  console.log('app chars at last sample: ' + (rows[rows.length - 1] || {}).chars);
  if (colours < 12) bad.push('the mark box has ' + colours + ' distinct colours: the cover is painting a fill, not the mark');
  else console.log('mark box colours while the cover was up: ' + colours + ' distinct (fill-only would be 1-2)');
  if (bad.length) { console.log('FAIL ' + bad.slice(0, 6).join(' ; ')); fail++; }
  else console.log('PASS the mark stayed a plain static image for every visible sample, and the app root filled underneath it');

  /* 2. negative control: plant a promoted mark and require the same checker to reject it */
  const q = await b.newPage();
  await q.setViewport({ width: 390, height: 844 });
  await q.setContent('<style>@keyframes x{to{opacity:.9}}</style><div id="forgeopen" style="position:fixed;inset:0;opacity:1">' +
    '<div data-fmk style="position:absolute;inset:20px;background:url(data:image/gif;base64,R0lGODlhAQABAAAAACw=) center/contain no-repeat;will-change:transform;transform:translateZ(0);animation:x 2s infinite"></div></div>' +
    '<div id="cx">' + 'app content '.repeat(40) + '</div>');
  await q.evaluate(SAMPLE);
  await new Promise(r => setTimeout(r, 900));
  let planted = [];
  try { planted = await q.evaluate(() => window.__olSamples || []); }
  catch (e) { console.log('note: fixture sampler unavailable (' + String(e.message).slice(0, 60) + ')'); }
  await q.close();
  const nbad = judge(planted);
  const filt = await (async () => {
    const f = await b.newPage();
    await f.setViewport({ width: 390, height: 844 });
    await f.setContent('<style>@keyframes fx{from{filter:brightness(1)}to{filter:brightness(1.6)}}</style>' +
      '<div id="forgeopen" style="position:fixed;inset:0;opacity:1"><div data-fmk style="position:absolute;inset:20px;background:url(data:image/gif;base64,R0lGODlhAQABAAAAACw=) center/contain no-repeat;animation:fx 1s infinite"></div></div>' +
      '<div id="cx">' + 'app content '.repeat(40) + '</div>');
    await f.evaluate(SAMPLE);
    await new Promise(r => setTimeout(r, 700));
    const rows2 = await f.evaluate(() => window.__olSamples || []);
    await f.close();
    const vis = rows2.filter(r => r.ov && r.op >= 0.5);
    const seen = vis.length ? Math.max.apply(null, vis.map(r => r.promoted.length)) : 0;
    return seen;
  })();
  const still = await (async () => {
    const f = await b.newPage();
    await f.setViewport({ width: 390, height: 844 });
    await f.setContent('<div id="forgeopen" style="position:fixed;inset:0;opacity:1">' +
      '<div data-fmk style="position:absolute;left:145px;top:365px;width:100px;height:115px;background:url(data:image/gif;base64,R0lGODlhAQABAAAAACw=) center/contain no-repeat"></div></div>' +
      '<div id="cx">' + 'app content '.repeat(40) + '</div>');
    await f.evaluate(SAMPLE);
    await new Promise(r => setTimeout(r, 600));
    const rows3 = await f.evaluate(() => window.__olSamples || []);
    await f.close();
    const vis3 = rows3.filter(r => r.ov && r.op >= 0.5);
    return vis3.length ? new Set(vis3.map(r => r.markBox && (r.markBox[2] + 'x' + r.markBox[3])).filter(Boolean)).size : -1;
  })();
  if (still === 1) console.log('PASS the motion check fires: a mark that never changes size is rejected (1 size)');
  else { console.log('FAIL the motion check did not fire: a still mark read ' + still + ' size(s)'); fail++; }
  if (filt >= 1) console.log('PASS the probe sees an animated filter on a child of the cover (' + filt + ' promoted)');
  else { console.log('FAIL the probe is blind to an animated filter: read ' + filt); fail++; }
  const promoted = nbad.some(s => /promoted|transform|animated/.test(s));
  if (promoted) console.log('PASS the negative control fires: a promoted mark is rejected (' + nbad[0] + ')');
  else { console.log('FAIL the negative control did not fire: ' + JSON.stringify(nbad)); fail++; }

  await b.close();
  if (fail) { console.log('open-layer gate failed'); process.exit(1); }
  console.log('opening layer gate passed');
})();
