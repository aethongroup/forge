#!/usr/bin/env node
// rtl-bidi-check.mjs — fails when a protocol or URL token inside a right-to-left
// string renders in flipped visual order (e.g. "cortex://" showing as "://cortex").
//
// Why a rendered check and not a text check: the flip is produced by the Unicode
// bidi algorithm at layout time. The characters in the source string are correct;
// only their visual order is wrong, so no string comparison can see it.
//
// Usage
//   node scripts/rtl-bidi-check.mjs                      # every locale json in public/i18n
//   node scripts/rtl-bidi-check.mjs --locales ar,he,fa   # a locale set
//   node scripts/rtl-bidi-check.mjs --string "…" --dir rtl   # one rendered string
//   node scripts/rtl-bidi-check.mjs --json               # machine output
//
// Isolation mode: the app wraps every Latin run in a right-to-left string at render time
// (src/i18n.js wrapLtrRuns). File mode measures what a user actually sees, so it applies that
// wrapper by default; --no-wrap measures the raw value and is how you reproduce a flip.
// String mode is raw by default, so a bad string fails. --wrap forces the wrapper in either mode.
//
// Exit code 1 when any token flips, 0 when all tokens read left-to-right on screen.
import fs from 'fs';
import path from 'path';
import puppeteer from 'puppeteer-core';
import { wrapLtrRuns } from './bidi-wrap.mjs';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const has = n => argv.includes('--' + n);

const RTL_DEFAULT = ['ar', 'he', 'fa', 'ur', 'ug', 'sd', 'ps', 'yi'];
const TOK = /(?:cortex|omni|https?|mailto|ftp):\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]*/g;
const TRIM = /[.,;:!?)\]]+$/;

const mode = has('string') ? 'string' : 'files';
const wrapMode = has('no-wrap') ? false : (has('wrap') ? true : mode === 'files');
const localeSet = arg('locales', null);
const locales = localeSet ? localeSet.split(',').map(s => s.trim()).filter(Boolean) : null;

// Build the work list: {locale, key, text}
const items = [];
if (mode === 'string') {
  items.push({ locale: arg('locale', '(arg)'), key: '(string)', text: arg('string', ''), dir: arg('dir', 'rtl') });
} else {
  const dirRoot = arg('i18n', 'public/i18n');
  const files = fs.readdirSync(dirRoot).filter(f => f.endsWith('.json'));
  for (const f of files) {
    const loc = f.replace(/\.json$/, '');
    if (loc === 'index' || loc === 'notice') continue;
    if (locales && !locales.includes(loc)) continue;
    const d = JSON.parse(fs.readFileSync(path.join(dirRoot, f), 'utf8'));
    for (const [k, v] of Object.entries(d)) {
      if (typeof v !== 'string' || !/:\/\//.test(v)) continue;
      items.push({ locale: loc, key: k, text: v, dir: RTL_DEFAULT.includes(loc) ? 'rtl' : 'ltr' });
    }
  }
}

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--font-render-hinting=none'],
});
const page = await browser.newPage();
await page.setViewport({ width: 360, height: 800, deviceScaleFactor: 2 });
await page.setContent(`<!doctype html><meta charset="utf-8"><style>
 #host{position:absolute;top:0;left:0;width:360px;padding:0;margin:0;
   font:400 13px "SF Pro Display",Inter,"Segoe UI Variable",system-ui,-apple-system,"Noto Sans",sans-serif;
   line-height:1.45;white-space:pre-wrap;word-break:normal;overflow-wrap:anywhere}
</style><div id="host"></div>`);

// Measure per-character x positions for one rendered string.
async function measure(text, dir) {
  return await page.evaluate((text, dir) => {
    const host = document.getElementById('host');
    host.setAttribute('dir', dir);
    host.textContent = text;
    const node = host.firstChild;
    if (!node) return { rects: [], map: {} };
    const cps = [...text];
    const range = document.createRange();
    const rects = [];
    const map = {};          // utf16 offset -> code-point index
    let u16 = 0;
    for (let i = 0; i < cps.length; i++) {
      const cp = cps[i];
      map[u16] = i;
      range.setStart(node, u16);
      range.setEnd(node, u16 + cp.length);
      const r = range.getBoundingClientRect();
      rects.push({ cp, x: Math.round(r.x * 100) / 100, w: Math.round(r.width * 100) / 100, line: Math.round(r.top) });
      u16 += cp.length;
    }
    map[u16] = cps.length;
    return { rects, map };
  }, text, dir);
}

const results = [];
for (const it of items) {
  // The rendered text: what the app's isolation pass makes of the value (or the value itself).
  it.rendered = wrapMode ? wrapLtrRuns(it.text) : it.text;
  const { rects, map } = await measure(it.rendered, it.dir);
  const tokens = [];
  TOK.lastIndex = 0;
  let m;
  while ((m = TOK.exec(it.rendered)) !== null) {
    const raw = m[0];
    const body = raw.replace(TRIM, '');
    const start = m.index;
    const end = start + body.length;
    const i0 = map[start], i1 = map[end];
    if (i0 === undefined || i1 === undefined) continue;
    const chars = [];
    for (let i = i0; i < i1; i++) if (rects[i] && rects[i].w > 0) chars.push(rects[i]);
    // Split into visual lines; a token that wraps must read left-to-right on each line.
    const lines = [];
    for (const c of chars) {
      const last = lines[lines.length - 1];
      if (last && last.line === c.line) last.chars.push(c); else lines.push({ line: c.line, chars: [c] });
    }
    const flips = [];
    for (const ln of lines) {
      for (let i = 1; i < ln.chars.length; i++) {
        if (ln.chars[i].x < ln.chars[i - 1].x - 0.5) {
          flips.push({ expectedAfter: ln.chars[i - 1].cp, got: ln.chars[i].cp, x: ln.chars[i].x, prevX: ln.chars[i - 1].x });
          break;
        }
      }
    }
    // What the eye sees: characters ordered by their measured x position, per line.
    const visual = lines.map(ln => [...ln.chars].sort((a, b) => a.x - b.x).map(c => c.cp).join('')).join(' | ');
    tokens.push({ token: body, visual, isolated: it.rendered.slice(Math.max(0, start - 1), start) === '\u2066' && it.rendered.slice(end, end + 1) === '\u2069', flips, wrapped: lines.length > 1 });
  }
  results.push({ ...it, tokens, failed: tokens.some(t => t.flips.length) });
}
await browser.close();

const bad = results.filter(r => r.failed);
const tokenCount = results.reduce((n, r) => n + r.tokens.length, 0);
if (has('json')) {
  console.log(JSON.stringify({ checked_values: results.length, checked_tokens: tokenCount, failing_values: bad.length,
    isolation: wrapMode ? 'app wrapLtrRuns' : 'raw',
    failures: bad.map(b => ({ locale: b.locale, key: b.key, text: b.text, tokens: b.tokens.filter(t => t.flips.length) })) }, null, 1));
} else {
  for (const b of bad) {
    for (const t of b.tokens.filter(t => t.flips.length)) {
      console.log(`FLIP ${b.locale}  ${b.key}`);
      console.log(`   source : ${b.text.slice(0, 140)}`);
      console.log(`   on screen: ${t.visual}`);
    }
  }
  console.log(`isolation: ${wrapMode ? 'app wrapLtrRuns (what the user sees)' : 'raw value'}`);
  console.log(`checked ${results.length} values / ${tokenCount} protocol tokens; failing values: ${bad.length}`);
}
process.exit(bad.length ? 1 : 0);
