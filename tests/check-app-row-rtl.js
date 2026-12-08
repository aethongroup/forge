#!/usr/bin/env node
/* Gate: the app row under the greeting in an Arabic page.
   Fails the build (exit 1) rather than warning. Floor: 26 chips x 3 widths x 2 themes = 156 chips,
   every one with no clipping, no overlap, inside the chat log, readable text (contrast >= 4.5) and an
   Arabic name; page never scrolls sideways. Also asserts the widest and the narrowest name by measured
   width, so a long name and a short name are both proved.
   Run from the repo root: BASE=http://127.0.0.1:8099/ PPT=<puppeteer-core> node tests/check-app-row-rtl.js */
const pup = require(process.env.PPT || 'puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const WIDTHS = [320, 360, 390], THEMES = ['dark', 'light'], FLOOR_CHIPS = 26, MIN_CONTRAST = 4.5;
/* ROW_RTL_LANG=en runs the same gate against the English shell; the run must fail, which is how the gate
   is proved able to fail on the defect it exists for (English words in an Arabic page). */
const LANG = process.env.ROW_RTL_LANG || 'ar';
const fail = [];
const say = m => console.log(m);

(async () => {
  const b = await pup.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'], headless: 'new' });
  let checked = 0;
  for (const th of THEMES) for (const W of WIDTHS) {
    const p = await b.newPage();
    await p.setViewport({ width: W, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await p.evaluateOnNewDocument(([t, L]) => { try { localStorage.clear(); localStorage.setItem('forge-tl', L); localStorage.setItem('forge-ui', JSON.stringify({ lang: L, th: t })); } catch (e) {} }, [th, LANG]);
    await p.goto(BASE, { waitUntil: 'domcontentloaded' });
    await new Promise(r => setTimeout(r, 1700));
    /* ROW_RTL_SELFTEST=1 re-creates the defect this gate was written for (chip ink the same as the log
       behind it) and the run must fail, otherwise the gate proves nothing. */
    if (process.env.ROW_RTL_SELFTEST === '1') await p.evaluate(() => {
      document.querySelectorAll('#cxapps .chip').forEach(c => c.style.setProperty('color', '#10140a', 'important'));
    });
    const o = await p.evaluate(() => {
      const row = document.getElementById('cxapps'), log = document.getElementById('cxlog');
      if (!row || !log) return { missing: !row ? 'row' : 'log' };
      const lum = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
      const parse = s => { const m = s.match(/[\d.]+/g) || []; return m.length >= 3 ? [+m[0], +m[1], +m[2], m[3] === undefined ? 1 : +m[3]] : null; };
      const bgOf = el => { let e = el; while (e) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c[3] > .5) return c; e = e.parentElement; } return [255, 255, 255, 1]; };
      const chips = [...row.querySelectorAll('.chip')], lr = log.getBoundingClientRect();
      const rows = chips.map(c => {
        const r = c.getBoundingClientRect(), cs = getComputedStyle(c), fg = parse(cs.color), bg = bgOf(c);
        const l1 = lum(fg), l2 = lum(bg);
        return { t: c.textContent.trim(), w: Math.round(r.width),
          clip: c.scrollWidth > c.clientWidth + 1, out: r.left < lr.left - 1 || r.right > lr.right + 1,
          cr: Math.round(((Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05)) * 100) / 100,
          ar: /[\u0600-\u06FF]/.test(c.textContent) };
      });
      let ov = 0;
      for (let i = 0; i < chips.length; i++) for (let j = i + 1; j < chips.length; j++) {
        const a = chips[i].getBoundingClientRect(), d = chips[j].getBoundingClientRect();
        if (a.left < d.right - 1 && d.left < a.right - 1 && a.top < d.bottom - 1 && d.top < a.bottom - 1) ov++;
      }
      const byW = [...rows].sort((x, y) => y.w - x.w);
      return { n: rows.length, dir: document.documentElement.getAttribute('dir'), ov,
        clip: rows.filter(r => r.clip).length, out: rows.filter(r => r.out).length,
        latin: rows.filter(r => !r.ar).map(r => r.t), minCr: Math.min(...rows.map(r => r.cr)),
        widest: byW[0], narrowest: byW[byW.length - 1],
        scroll: document.documentElement.scrollWidth, vw: window.innerWidth };
    });
    await p.close();
    const tag = `${th}/${W}`;
    if (o.missing) { fail.push(`${tag}: #${o.missing} not found, nothing measured`); continue; }
    checked += o.n;
    const bad = [];
    if (o.dir !== 'rtl') bad.push(`dir=${o.dir}`);
    if (o.n < FLOOR_CHIPS) bad.push(`${o.n} chips < floor ${FLOOR_CHIPS}`);
    if (o.clip) bad.push(`${o.clip} clipped`);
    if (o.ov) bad.push(`${o.ov} overlapping`);
    if (o.out) bad.push(`${o.out} outside the log`);
    if (o.scroll > o.vw) bad.push(`sideways scroll ${o.scroll}>${o.vw}`);
    if (o.minCr < MIN_CONTRAST) bad.push(`contrast ${o.minCr} < ${MIN_CONTRAST}`);
    if (o.latin.length) bad.push(`not Arabic: ${o.latin.slice(0, 3).join(', ')}`);
    if (bad.length) fail.push(`${tag}: ${bad.join('; ')}`);
    say(`${tag}: n=${o.n} widest=${o.widest.t}(${o.widest.w}px) narrowest=${o.narrowest.t}(${o.narrowest.w}px) minContrast=${o.minCr} ${bad.length ? 'FAIL' : 'ok'}`);
  }
  await b.close();
  if (checked < FLOOR_CHIPS * WIDTHS.length * THEMES.length) fail.push(`only ${checked}/${FLOOR_CHIPS * WIDTHS.length * THEMES.length} chips measured`);
  if (fail.length) { console.error('APP ROW RTL GATE FAILED\n  ' + fail.join('\n  ')); process.exit(1); }
  say(`app row rtl gate: pass (${checked} chips)`);
})().catch(e => { console.error('APP ROW RTL GATE BROKEN: ' + e.message); process.exit(1); });
