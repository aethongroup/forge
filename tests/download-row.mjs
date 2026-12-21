/* The download row on FORGE's own page, held to what it may claim.
   Run: node tests/download-row.mjs        (no network, no browser, no server)

   Why this exists: until 2026-12-21 the page offered no way to install FORGE at all - no link to a file, no
   reference to the download route, no install prompt. The row now reads the feed, so each button prints the
   version of the file its own link hands over. The feed carries three different numbers across six files
   (1.0.53 for windows, linux and linux-deb; 1.0.49 for android; 1.0.47 for mac and mac-intel), so one number
   printed over the row would be a lie about five of them. A platform the feed does not carry must not be drawn,
   because a button with no file behind it is the six-404 defect in a nicer shape. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(here, '..', 'public', 'index.html'), 'utf8');
const a = html.indexOf('/* THE DOWNLOAD ROW IS BUILT FROM THE FEED');
const b = html.indexOf('</script>', a);
if (a < 0 || b < 0) { console.log('FAIL the download row script is not in public/index.html where this test looks for it'); process.exit(1); }
const code = html.slice(a, b);

/* WHERE THE ROW MUST NOT BE. The first attempt at this row was inserted before a `<footer>` that turned out
   to belong to pageHtml() - the template for the sites FORGE's users generate - so it would have shipped my
   markup inside every customer's page and broken the builder. A careful read caught it; this case is what
   catches it next time. The row belongs in the site's own document, which is above that function. */
const pageHtmlAt = html.indexOf('function pageHtml');
if (pageHtmlAt >= 0 && a > pageHtmlAt) {
  console.log('FAIL the download row sits inside pageHtml(), the generated-site template, so it would ship in every customer page');
  process.exit(1);
}
if (html.split('/* THE DOWNLOAD ROW IS BUILT FROM THE FEED').length !== 2) {
  console.log('FAIL the row marker appears more than once, so one copy can drift from the other');
  process.exit(1);
}

const FEED = { products: { forge: { platforms: {
  windows: { state: 'build', version: '1.0.53' }, linux: { state: 'build', version: '1.0.53' },
  'linux-deb': { state: 'build', version: '1.0.53' }, android: { state: 'build', version: '1.0.49' },
  mac: { state: 'build', version: '1.0.47' }, 'mac-intel': { state: 'build', version: '1.0.47' },
} } } };

function mk(tag) {
  return { tag, children: [], style: {}, attrs: {}, textContent: '', _h: '',
    setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.children.push(c); } };
}
const doc = (row, note) => ({ getElementById: (id) => (id === 'getforge-row' ? row : id === 'getforge-note' ? note : null), createElement: mk });
const run = (d, feed) => new Function('document', 'fetch', code + '\n;return new Promise(r=>setTimeout(r,50));')(d, async () => ({ json: async () => feed }));

const bad = [];
const row = mk('div'), note = mk('p');
await run(doc(row, note), FEED);
const anchors = row.children.filter(c => c.tag === 'a');
const want = [['windows', '1.0.53'], ['mac', '1.0.47'], ['mac-intel', '1.0.47'], ['linux', '1.0.53'], ['linux-deb', '1.0.53'], ['android', '1.0.49']];
if (anchors.length !== want.length) bad.push(`drew ${anchors.length} button(s) for ${want.length} published platforms`);
for (const [plat, ver] of want) {
  const el = anchors.find(x => (x.href || '').endsWith('/dl/forge/' + plat));
  if (!el) { bad.push(`no button for ${plat}`); continue; }
  if (!el.children.map(c => c.textContent).join(' ').includes(ver)) bad.push(`${plat} does not print the version its own file is (${ver})`);
}
const labels = anchors.map(x => x.children.map(c => c.textContent).join(' '));
if (new Set(labels).size !== labels.length) bad.push('two buttons print the same label, so one version stands over another file');
if (note.innerHTML) bad.push('a note was drawn on a read that worked');

const trimmed = JSON.parse(JSON.stringify(FEED));
delete trimmed.products.forge.platforms['mac-intel'];
const row2 = mk('div'), note2 = mk('p');
await run(doc(row2, note2), trimmed);
if (row2.children.some(c => (c.href || '').endsWith('/dl/forge/mac-intel'))) bad.push('a platform with no published build was drawn anyway');

const empty = { products: { forge: { platforms: {} } } };
const row3 = mk('div'), note3 = mk('p');
await run(doc(row3, note3), empty);
if (row3.children.length) bad.push('buttons were drawn with an empty feed');
if (!note3.innerHTML) bad.push('an empty feed drew nothing and said nothing');

for (const m of bad) console.log('FAIL ' + m);
if (bad.length) { console.log(`download-row: ${bad.length} case(s) failed`); process.exit(1); }
console.log('download-row: 6 buttons, each printing the version of its own file (1.0.53 x3, 1.0.49, 1.0.47 x2), no duplicated label, a platform with no build not drawn, and an empty feed that says so instead of drawing nothing');
