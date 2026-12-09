/* Projects manager: one chip beside the shell's own list, a panel that lists projects, and copy/delete that
   persist. Opening must go through the shell's own chip - there must be exactly one open path. */
const pup = require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core');
const { assertSubject } = require('./lib/subject.js');
const U = process.argv[2] || process.env.BASE || 'http://127.0.0.1:8099/';
(async () => {
  const b = await pup.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 390, height: 844 });
  await p.goto(U, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#cx', { timeout: 15000 }).catch(() => {});
  await assertSubject(p, { marker: '#cx' });
  await new Promise(r => setTimeout(r, 2200));
  let fail = 0;
  const chk = (ok, m) => { if (ok) console.log('PASS ' + m); else { console.log('FAIL ' + m); fail++; } };

  const r1 = await p.evaluate(async () => {
    const seed = [{ name: 'Nile', pages: [{ t: 'Home' }] }, { name: 'Sunrise', pages: [{ t: 'Home' }] }];
    localStorage.setItem('forge-projects', JSON.stringify(seed));
    if (window.histUI) window.histUI();
    await new Promise(r => setTimeout(r, 300));
    const P = window.__forgeProjects;
    return { chip: !!document.getElementById('prjchip'), hist: document.getElementById('hist').children.length, hasApi: !!P };
  });
  chk(r1.chip, 'the manager chip is mounted beside the shell list');
  chk(r1.hist === 2, 'the shell still lists both projects as its own chips (' + r1.hist + ')');
  chk(r1.hasApi, 'manager API present');

  const r2 = await p.evaluate(async () => {
    const P = window.__forgeProjects; P.open();
    await new Promise(r => setTimeout(r, 250));
    const rows = document.querySelectorAll('#prjlist .srow').length;
    document.querySelector('#prj0 [data-a=dup]').click();
    await new Promise(r => setTimeout(r, 250));
    const afterDup = JSON.parse(localStorage.getItem('forge-projects')).length;
    const rowsAfter = document.querySelectorAll('#prjlist .srow').length;
    document.querySelector('#prj1 [data-a=del]').click();
    await new Promise(r => setTimeout(r, 250));
    const afterDel = JSON.parse(localStorage.getItem('forge-projects')).length;
    const names = JSON.parse(localStorage.getItem('forge-projects')).map(x => x.name);
    return { rows, afterDup, rowsAfter, afterDel, names };
  });
  chk(r2.rows === 2, 'the panel lists both projects (' + r2.rows + ')');
  chk(r2.afterDup === 3 && r2.rowsAfter === 3, 'copy adds one and the panel redraws (' + r2.afterDup + '/' + r2.rowsAfter + ')');
  chk(r2.afterDel === 2, 'delete removes one (' + r2.afterDel + ')');
  chk(r2.names.some(n => /نسخة|copy/.test(n)), 'the copy is named as a copy: ' + JSON.stringify(r2.names));

  const r3 = await p.evaluate(async () => {
    const P = window.__forgeProjects; P.open();
    await new Promise(r => setTimeout(r, 200));
    const before = document.getElementById('prjov').style.display;
    document.querySelector('#prj0 [data-a=open]').click();
    await new Promise(r => setTimeout(r, 500));
    const ov = document.getElementById('prjov');
    const form = document.getElementById('form');
    return { before, panelClosed: !ov || ov.style.display === 'none', formHidden: form ? getComputedStyle(form).display === 'none' : null };
  });
  chk(r3.before === 'flex', 'the panel opens');
  chk(r3.panelClosed, 'open closes the panel');
  chk(r3.formHidden !== false, 'open goes through the shell (the intro/form is put away)');

  await b.close();
  if (fail) { console.log('projects gate failed'); process.exit(1); }
  console.log('projects gate passed');
})();
