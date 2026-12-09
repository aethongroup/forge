/* QR gate: the code must decode back to the exact live link with an independent decoder (jsqr), must refuse a link
   too long for it instead of drawing a wrong code, and must save a real PNG. Every assertion names its number. */
const pup = require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core');
const jsQR = (() => { try { return require(process.env.JSQR || '/tmp/forge/t/node_modules/jsqr'); } catch (e) {
  console.log('NOT RUN: the jsqr decoder is not installed for this gate, so no code can be decoded (' + String(e.message).split('\n')[0] + ')');
  process.exit(78); } })();
const { assertSubject } = require('./lib/subject.js');
const fs = require('fs');
const U = process.argv[2] || process.env.BASE || 'http://127.0.0.1:8099/';
const URL_OK = 'https://forge-publish.aethongroup.workers.dev/s/2f91f2434b/';
(async () => {
  const b = await pup.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 390, height: 844 });
  await p.goto(U, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#cx', { timeout: 15000 }).catch(() => {});
  await assertSubject(p, { marker: '#cx' });
  await new Promise(r => setTimeout(r, 2000));
  let fail = 0;
  const chk = (ok, m) => { if (ok) console.log('PASS ' + m); else { console.log('FAIL ' + m); fail++; } };

  const api = await p.evaluate(() => !!window.__forgeQR && typeof window.__forgeQR.svg === 'function');
  chk(api, 'the page exposes the QR generator');
  if (!api) { await b.close(); process.exit(1); }

  /* rasterise a QR in the page and hand the pixels back, so an outside decoder judges it */
  const pixels = async (text) => p.evaluate((t) => {
    const svg = window.__forgeQR.svg(t);
    if (!svg) return null;
    return new Promise(res => {
      const im = new Image();
      im.onload = () => {
        const c = document.createElement('canvas'); c.width = c.height = 512;
        const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
        g.fillStyle = '#fff'; g.fillRect(0, 0, 512, 512); g.drawImage(im, 0, 0, 512, 512);
        const d = g.getImageData(0, 0, 512, 512);
        res({ w: d.width, h: d.height, data: Array.from(d.data) });
      };
      im.onerror = () => res(null);
      im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    });
  }, text);

  const px = await pixels(URL_OK);
  chk(!!px && px.w === 512, 'a publish-sized link produces a QR image');
  const dec = px ? jsQR(Uint8ClampedArray.from(px.data), px.w, px.h) : null;
  chk(!!dec && dec.data === URL_OK, 'an outside decoder reads the exact link back: ' + JSON.stringify(dec && dec.data));

  const other = 'https://example.com/other/';
  const px2 = await pixels(other);
  const dec2 = px2 ? jsQR(Uint8ClampedArray.from(px2.data), px2.w, px2.h) : null;
  chk(!!dec2 && dec2.data === other && dec2.data !== (dec && dec.data), 'a different link decodes to itself, not to the first one');

  const blank = jsQR(Uint8ClampedArray.from(new Array(512 * 512 * 4).fill(255)), 512, 512);
  chk(blank === null, 'the decoder is able to fail: a blank image decodes to nothing');

  const cap = await p.evaluate(() => {
    const mk = (n) => 'https://x.dev/' + 'a'.repeat(n - 14);
    return { ok106: !!window.__forgeQR.svg(mk(106)), over107: window.__forgeQR.svg(mk(107)) };
  });
  chk(cap.ok106 === true, 'a 106-byte link still fits');
  chk(cap.over107 === null, 'a 107-byte link is refused rather than drawn wrong');

  /* the overlay: unreachable before publishing, real QR and a real PNG after */
  const miss = await p.evaluate(() => {
    window.site = { name: 'Nile Cafe', kind: 'site', pages: [{ t: 'Home', secs: [] }] };
    window.__forgeQR.open();
    const d = document.getElementById('ovqr');
    const m = document.getElementById('qrmiss');
    return { open: !!d && d.classList.contains('on'), text: m ? m.textContent.trim().slice(0, 60) : '' };
  });
  chk(miss.open && /Publish|انشر/.test(miss.text), 'before publishing it says so instead of drawing an empty code: ' + JSON.stringify(miss));

  fs.mkdirSync('/tmp/dlq', { recursive: true });
  fs.readdirSync('/tmp/dlq').forEach(f => { try { fs.unlinkSync('/tmp/dlq/' + f) } catch (e) {} });
  const client = await p.createCDPSession();
  try { await client.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: '/tmp/dlq', eventsEnabled: true }); }
  catch (e) { await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: '/tmp/dlq' }); }
  const after = await p.evaluate((u) => {
    window.site = { name: 'Nile Cafe', kind: 'site', pages: [{ t: 'Home', secs: [] }], pubId: u.id };
    localStorage.setItem('forge-pub-url', u.base);
    window.__forgeQR.open();
    const svg = document.querySelector('#qrbox svg');
    document.getElementById('qrsp').click();
    return { svg: !!svg, url: (document.getElementById('qrurl') || {}).textContent, chips: [...document.querySelectorAll('#ovqr .chip')].map(c => c.id) };
  }, { id: '2f91f2434b', base: 'https://forge-publish.aethongroup.workers.dev' });
  chk(after.svg === true && after.url === URL_OK, 'with a published project the overlay builds the live link from storage and shows the code: ' + JSON.stringify(after.url));
  await new Promise(r => setTimeout(r, 1500));
  const pngs = fs.readdirSync('/tmp/dlq').filter(f => /\.png$/i.test(f));
  const buf = pngs.length ? fs.readFileSync('/tmp/dlq/' + pngs[0]) : Buffer.alloc(0);
  const isPng = buf.length > 24 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const w = isPng ? buf.readUInt32BE(16) : 0, h = isPng ? buf.readUInt32BE(20) : 0;
  chk(pngs.length === 1 && isPng && w === 640 && h === 640, 'Save PNG writes one real 640x640 PNG (' + JSON.stringify(pngs) + ' ' + w + 'x' + h + ')');

  /* the saved file itself must scan: PIL reads the PNG, jsqr reads the pixels - neither is the code that drew it */
  let dec3 = null;
  if (pngs.length === 1) {
    const { execFileSync } = require('child_process');
    try {
      const raw = execFileSync('python3', ['-c',
        "import json,sys\nfrom PIL import Image\nim=Image.open(sys.argv[1]).convert('RGBA')\nprint(json.dumps({'w':im.width,'h':im.height,'d':list(im.tobytes())}))",
        '/tmp/dlq/' + pngs[0]], { maxBuffer: 64 * 1024 * 1024 });
      const o = JSON.parse(raw.toString());
      dec3 = jsQR(Uint8ClampedArray.from(o.d), o.w, o.h);
    } catch (e) { console.log('note: could not read the PNG back (' + e.message.slice(0, 60) + ')'); }
  }
  chk(!!dec3 && dec3.data === URL_OK, 'the saved PNG decodes to the same link: ' + JSON.stringify(dec3 && dec3.data));

  const chips = await p.evaluate(() => {
    const f = document.getElementById('qrb');
    const s = document.getElementById('srqr');
    return { files: !!(f && f.textContent.trim()), settings: !!(s && s.textContent.trim()) };
  });
  chk(chips.files && chips.settings, 'both entry points carry a QR action: ' + JSON.stringify(chips));

  await b.close();
  if (fail) { console.log('qr gate failed'); process.exit(1); }
  console.log('qr gate passed');
})();
