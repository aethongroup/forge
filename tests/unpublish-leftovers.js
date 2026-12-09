/* Takes down anything a gate published and could not remove.

   The gates write every store they publish to tests/.evidence/published.jsonl the moment it exists, before
   any screenshot, click or assertion can fail. The sweep workflow runs this file in a step marked
   "if: always()", so a gate that dies mid-run still leaves its id and key on disk for this to clean up.

   Run: node tests/unpublish-leftovers.js
   Exit 0 = nothing is left published (or nothing was published); 1 = a page is still up and needs a person. */
const fs = require('fs');
const path = require('path');

const WORKER = 'https://forge-publish.aethongroup.workers.dev';
const ORIGIN = 'https://aethonforge.pages.dev';
const EV = process.env.EVIDENCE_DIR || path.join(__dirname, '.evidence');
const SPILL = path.join(EV, 'published.jsonl');

if (!fs.existsSync(SPILL)) {
  console.log('nothing was published this run (no ' + SPILL + ')');
  process.exit(0);
}

const rows = fs.readFileSync(SPILL, 'utf8').split('\n').filter(Boolean).map(l => {
  try { return JSON.parse(l); } catch (e) { return null; }
}).filter(Boolean);

(async () => {
  let left = 0;
  for (const r of rows) {
    if (!r.id) continue;
    const url = WORKER + '/s/' + r.id + '/';
    const before = await fetch(url).then(x => x.status).catch(() => 0);
    if (before === 404) { console.log('already gone: ' + r.gate + ' ' + r.id); continue; }
    const del = await fetch(WORKER + '/unpublish', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN },
      body: JSON.stringify({ id: r.id, key: r.key }),
    }).then(x => x.json()).catch(e => ({ ok: false, error: String(e && e.message) }));
    const after = await fetch(url).then(x => x.status).catch(() => 0);
    if (del.ok === true && after === 404) console.log('taken down: ' + r.gate + ' ' + r.id);
    else {
      left++;
      console.log('STILL UP: ' + r.gate + ' ' + r.id + ' -> ' + url + ' answers ' + after + ' (unpublish said ' + JSON.stringify(del) + ')');
    }
  }
  if (left) { console.log('LEFT BEHIND: ' + left + ' page(s) still published - a person has to remove them'); process.exit(1); }
  console.log('no page left behind');
})();
