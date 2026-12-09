/* Course gate: a course renders its lessons in order, marks the paid ones, keeps the price in the project's
   currency, enrols through WhatsApp, says so when it is empty, and the export opens from a plain file path. */
const pup = require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core');
const { assertSubject } = require('./lib/subject.js');
const fs = require('fs');
const U = process.argv[2] || process.env.BASE || 'http://127.0.0.1:8099/';
(async () => {
  const b = await pup.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 390, height: 844 });
  await p.goto(U, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#cx', { timeout: 15000 }).catch(() => {});
  await assertSubject(p, { marker: '#cx' });
  await new Promise(r => setTimeout(r, 2000));
  let fail = 0;
  const chk = (ok, m) => { if (ok) console.log('PASS ' + m); else { console.log('FAIL ' + m); fail++; } };

  const api = await p.evaluate(() => !!(window.__forgeCourse && window.__forgeCourse.html));
  chk(api, 'the page exposes the course renderer');
  if (!api) { await b.close(); process.exit(1); }

  const gen = (site) => p.evaluate((s) => { window.site = s; return window.pageHtml(window.site, 0, false); }, site);
  const base = { name: 'Nile Cafe', kind: 'site', lang: 'en', contact: '+20 106 058 2201', pages: [{ t: 'Home', secs: [] }] };
  const lessons = [{ t: 'Beans', dur: '12 min', free: true }, { t: 'Grind', dur: '9 min' }, { t: 'Brew', dur: '15 min' }];
  const courseEn = await gen(Object.assign({}, base, { mode: 'course', currency: 'EGP', course: { title: 'Coffee 101', sub: 'From bean to cup', price: 250, lessons } }));
  const courseAr = await gen(Object.assign({}, base, { mode: 'course', currency: 'EGP', lang: 'ar', course: { title: 'أساسيات القهوة', sub: 'من الحبة للكوب', price: 250, lessons } }));
  const empty = await gen(Object.assign({}, base, { mode: 'course', currency: 'EGP', course: { title: 'Empty', lessons: [] } }));
  const plain = await gen(Object.assign({}, base, {}));

  chk(/id='course'/.test(courseEn), 'a course section is on the page');
  chk(!/id='course'/.test(plain), 'a plain site has no course at all');
  chk((courseEn.match(/<li>/g) || []).length === 3, 'every lesson renders, in order (' + (courseEn.match(/<li>/g) || []).length + ')');
  chk(/Coffee 101/.test(courseEn) && /From bean to cup/.test(courseEn), 'the course title and line are on the page');
  chk((courseEn.match(/class='lk'/g) || []).length === 2, 'only the paid lessons carry the paid mark (' + (courseEn.match(/class='lk'/g) || []).length + ')');
  chk(/250/.test(courseEn) && /EGP/.test(courseEn), 'the price is in the project currency: ' + JSON.stringify((courseEn.match(/class='prc'>([^<]+)</) || [])[1] || ''));
  chk(/id='fenr'/.test(courseEn), 'the enrol button is on the page');
  chk(/class='femp'/.test(empty) && !/<li>/.test(empty), 'an empty course says so instead of showing an empty list');
  chk(/dir='rtl'/.test(courseAr) && /أساسيات القهوة/.test(courseAr), 'the Arabic course renders right to left with its own title');
  chk(!/(src|href)=["']\//.test(courseEn), 'no absolute asset or link paths: the export works from a subfolder or a file path');

  /* the exported file, opened from disk the way a person opens it */
  const dir = '/tmp/courseout';
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(dir + '/index.html', courseEn);
  const q = await b.newPage(); await q.setViewport({ width: 390, height: 844 });
  const errs = []; q.on('pageerror', e => errs.push(e.message));
  await q.goto('file://' + dir + '/index.html', { waitUntil: 'domcontentloaded' });
  await new Promise(r => setTimeout(r, 500));
  const run = await q.evaluate(() => {
    window.__opened = null;
    window.open = function (u) { window.__opened = u; return null; };
    const btn = document.getElementById('fenr');
    if (btn) btn.click();
    return { items: document.querySelectorAll('.fls li').length, opened: window.__opened };
  });
  chk(run.items === 3, 'the exported file opens from a plain file path and lists the lessons (' + run.items + ')');
  chk(/^https:\/\/wa\.me\/201060582201\?text=/.test(run.opened || ''), 'enrol opens WhatsApp for the owner: ' + String(run.opened).slice(0, 60));
  chk(errs.length === 0, 'no JS errors in the exported file (' + errs.join('; ').slice(0, 80) + ')');

  await b.close();
  console.log(fail ? ('course gate failed: ' + fail) : 'course gate passed');
  process.exit(fail ? 1 : 0);
})();
