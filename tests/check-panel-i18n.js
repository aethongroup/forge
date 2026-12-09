/* Panel language gate: the owner's dashboard speaks the language the owner picked.

   The panel is drawn by its own script block with its own tx(). That tx() used to be Arabic-or-English,
   so a German owner published a German site and then managed it in English: "What this project is",
   "Currency", "Save". The packs had the translations the whole time; the panel never asked for them.

   This gate loads the app in two non-English locales with the packs loaded, opens the panel's settings
   tab and its products tab, and asserts that no English source string from the panel's own tx() calls is
   still on screen. Names that are not words to translate are allowed and listed here with the reason.

   Run: BASE=<local app> PPT=<puppeteer-core> node tests/check-panel-i18n.js
   Exit 0 = every panel string came back translated in both locales; 1 = a string stayed English;
   78 = the panel or the pack did not load, which means the gate measured nothing. */
const pup = require(process.env.PPT || '/tmp/forge/t/node_modules/puppeteer-core');
const fs = require('fs');
const path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const LOCALES = (process.env.LOCALES || 'de,fr').split(',');

/* Words that stay as they are: brands and codes, not translation misses. */
const KEEP = [
  ['Forge', 'the product name'],
  ['WhatsApp', 'a brand'],
  ['Facebook', 'a brand'],
  ['Google Analytics', 'a brand'],
  ['EGP', 'a currency code'],
  ['USD', 'a currency code'],
  ['EUR', 'a currency code'],
  ['SAR', 'a currency code'],
];
const keepWhy = s => (KEEP.find(([k]) => k === s) || [])[1];

/* The English sources the panel itself asks to translate. Read from the panel block so the list cannot
   drift away from the code: a new label is covered the moment it is written. */
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const panel = html.slice(html.indexOf('<script id="forgeStore">'), html.indexOf('</script>', html.indexOf('<script id="forgeStore">')));
const sources = [...new Set([...panel.matchAll(/tx\("([^"]{3,})",\s*"/g)].map(m => m[1]))];

const fail = [];
const chk = (ok, m) => { console.log((ok ? 'PASS ' : 'FAIL ') + m); if (!ok) fail.push(m); };

(async () => {
  if (!sources.length) { console.log('NOT RUN: no tx() strings found in the panel block - the parse is wrong'); process.exit(78); }
  console.log('panel English sources: ' + sources.length);

  const b = await pup.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });

  for (const loc of LOCALES) {
    const p = await b.newPage();
    await p.setViewport({ width: 390, height: 844 });
    await p.evaluateOnNewDocument((l) => {
      try {
        localStorage.clear();
        localStorage.setItem('forge-ui', JSON.stringify({ lang: l, th: 'dark' }));
        localStorage.setItem('forge-tl', l);
      } catch (e) {}
    }, loc);
    await p.goto(BASE, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#cx', { timeout: 20000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 2500));

    /* Exact label and button text, not the page's textContent: a substring test flags "Save" because
       "Save tracking" contains it, which is a false positive of exactly the kind this gate exists to avoid. */
    const seen = await p.evaluate(() => {
      window.site = { name: 'Nile Cafe', kind: 'store', lang: 'de', mode: 'store', currency: 'EUR', products: [{ id: 'p1', name: 'Espresso', price: 45 }], pages: [{ t: 'Home', secs: [] }] };
      const stb = document.getElementById('stb'); if (stb) stb.click();
      const grab = () => [...document.querySelectorAll('#fvsttb button, #fvstb button, #fvstb label, #fvstb b, #fvstb .chip')]
        .map(e => (e.textContent || '').trim()).filter(Boolean);
      const out = { pack: window.TLD ? Object.keys(window.TLD).length : 0, labels: [] };
      const t1 = document.getElementById('fvstt_settings'); if (t1) t1.click();
      out.labels.push(...grab());
      const t2 = document.getElementById('fvstt_products'); if (t2) t2.click();
      out.labels.push(...grab());
      out.settingsLen = out.labels.join(' ').length;
      return out;
    });

    if (!seen.pack || !seen.settingsLen) {
      console.log('NOT RUN: ' + loc + ' loaded no pack or no panel (pack keys ' + seen.pack + ')');
      await p.close(); await b.close(); process.exit(78);
    }

    const stillEnglish = sources.filter(s => !keepWhy(s) && seen.labels.includes(s));
    chk(stillEnglish.length === 0, loc + ': no English panel label survives (' + sources.length + ' sources checked, ' + seen.labels.length + ' labels rendered, ' + stillEnglish.length + ' English: ' + JSON.stringify(stillEnglish) + ')');
    chk(seen.settingsLen > 40, loc + ': the panel actually rendered (' + seen.settingsLen + ' chars of labels)');
    await p.close();
  }

  await b.close();
  if (fail.length) { console.log('PANEL I18N FAILED: ' + fail.length + ' step(s)'); process.exit(1); }
  console.log('panel language gate passed: the dashboard speaks the locale it is loaded in');
})();
