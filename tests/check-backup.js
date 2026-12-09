/* Backup and restore: export the project list, wipe it, restore it, and require the projects back identical.
   Controls: a malformed payload must be refused WITHOUT wiping the list, and a v8-shaped payload
   ({d:"<json>"} wrappers) must restore. Also asserts the settings row exists in both languages. */
const pup = require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core');
const { assertSubject } = require('./lib/subject.js');
const U = process.argv[2] || process.env.BASE || 'http://127.0.0.1:8099/';
(async () => {
  const b = await pup.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage();
  await p.setViewport({ width: 390, height: 844 });
  await p.goto(U, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#cx', { timeout: 15000 }).catch(() => {});
  await assertSubject(p, { marker: '#cx' });
  await new Promise(r => setTimeout(r, 1500));
  let fail = 0;
  const r = await p.evaluate(() => {
    const B = window.__forgeBackup;
    if (!B) return { error: 'window.__forgeBackup missing' };
    const seed = [{ name: 'Nile', pages: [{ t: 'Home' }] }, { name: 'Sunrise', pages: [{ t: 'Home' }] }];
    localStorage.setItem('forge-projects', JSON.stringify(seed));
    const exported = B.backupData();
    localStorage.setItem('forge-projects', '[]');
    const back = B.restoreData(JSON.parse(JSON.stringify(exported)));
    const after = B.list();
    const identical = JSON.stringify(after) === JSON.stringify(seed);
    // control 1: garbage must be refused and must not wipe what is there
    const before = JSON.stringify(B.list());
    const bad = B.restoreData({ nonsense: true });
    const untouched = JSON.stringify(B.list()) === before;
    // control 2: v8 shape, d as a JSON string, plus two unusable entries
    const v8 = B.restoreData({ projects: [{ id: 'a', d: JSON.stringify({ name: 'FromV8', pages: [] }) }, { d: '{not json' }, null] });
    return { exportedProjects: exported.projects.length, back, identical, bad, untouched, v8, listNow: B.list().map(x => x.name) };
  });
  if (r.error) { console.log('FAIL ' + r.error); process.exit(1); }
  const check = (ok, msg) => { if (ok) console.log('PASS ' + msg); else { console.log('FAIL ' + msg); fail++; } };
  check(r.exportedProjects === 2, 'export carries both projects (' + r.exportedProjects + ')');
  check(r.back.ok && r.back.restored === 2, 'restore reports 2 restored: ' + JSON.stringify(r.back));
  check(r.identical, 'the restored list is identical to the exported one');
  check(r.bad.ok === false && r.untouched, 'a malformed payload is refused and the list is untouched');
  check(r.v8.ok && r.v8.restored === 1 && r.v8.skipped === 2, 'a v8-shaped payload restores 1 and skips 2: ' + JSON.stringify(r.v8));
  for (const lang of ['en', 'ar']) {
    await p.evaluate((l) => { localStorage.setItem('forge-ui', JSON.stringify({ lang: l })); localStorage.removeItem('forge-tl'); }, lang);
    await p.reload({ waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#cx', { timeout: 15000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 1800));
    const ui = await p.evaluate(() => {
      const btn = document.getElementById('cxset'); if (btn) btn.click();
      return new Promise(res => setTimeout(() => {
        const row = document.getElementById('srBk');
        const bk = document.getElementById('srbk'), rs = document.getElementById('srrs');
        res({ row: !!row, bk: bk && bk.textContent.trim(), rs: rs && rs.textContent.trim() });
      }, 500));
    });
    check(ui.row && ui.bk && ui.rs, 'settings row present in ' + lang + ': ' + JSON.stringify(ui));
    if (lang === 'ar') check(/نسخة احتياطية/.test(ui.bk || '') && /استعادة/.test(ui.rs || ''), 'Arabic labels render');
  }
  await b.close();
  if (fail) { console.log('backup gate failed'); process.exit(1); }
  console.log('backup gate passed');
})();
