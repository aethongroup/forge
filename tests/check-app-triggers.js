/* App-trigger integrity gate.
   Rule (parent, 20:49): a trigger either builds the app it names or says it cannot - it never builds a different one.
   For every app the usage guide names, this asserts the built template is the one the guide promised. A phrase that
   builds a neighbouring template FAILS with the template it actually got, so a new template cannot quietly inherit
   a neighbour's pattern. Apps that do not exist yet are listed with expect:null and fail until they are real. */
const pup = require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core');
const U = process.argv[2] || process.env.BASE || 'http://127.0.0.1:8099/';

/* the guide's 20 apps, in the guide's own words -> the template that must be built */
const APPS = [
  ['عايز تطبيق مهام', 'todo'],
  ['عايز تطبيق ملاحظات', 'notes'],
  ['عايز تطبيق آلة حاسبة', 'calc'],
  ['عايز تطبيق مؤقت', 'timer'],
  ['عايز تطبيق مصروفات', 'money'],
  ['عايز تطبيق عادات', 'habit'],
  ['عايز تطبيق حجوزات ومواعيد', 'book'],
  ['عايز تطبيق فواتير', 'invoice'],
  ['عايز تطبيق فلاش كاردز', 'cards'],
  ['عايز تطبيق قائمة تسوق', 'stock'],
  ['عايز تطبيق حضور وغياب', 'attendance'],
  ['عايز تطبيق درجات', 'grades'],
  ['عايز عداد تسبيح', 'counter'],
  ['عايز تطبيق دفتر تليفونات', 'contacts'],
  ['عايز تطبيق مؤشر كتلة الجسم', 'bmi'],
  ['عايز حاسبة اقساط', 'installment'],
  ['عايز تطبيق بومودورو', 'pomodoro'],
  ['عايز تطبيق شرب المياه', 'water'],
  ['عايز تطبيق محوّل وحدات', 'unit'],
  ['عايز تطبيق يومية المبيعات', 'sales']
];


/* precedence: a phrase carrying BOTH a neighbour's word and this app's word must reach this app.
   This is what makes trigger ORDER a tested property instead of an accident of the array. */
const PRECEDENCE = [
  ['حاسبة اقساط', 'installment'],                                  // حاسبة (calc) + اقساط -> instalments, not the calculator
  ['عايز حاسبة للأقساط الشهرية', 'installment'],
  ['عايز تطبيق يومية المبيعات للمحل', 'sales'],                     // محل (shop) + يومية المبيعات -> sales log, not the shop manager
  ['برنامج يومية مبيعات لمحل ملابس', 'sales'],
  ['عايز تطبيق متابعة شرب المياه', 'water'],
  ['water intake tracker', 'water'],
  ['unit converter', 'unit'],
  ['عايز محول وحدات', 'unit'],
  ['order form', 'order'],
  ['عايز نموذج طلب', 'order'],
  ['team roster', 'team'],
  ['عايز تطبيق فريق العمل', 'team'],
  ['saved places', 'places'],
  ['عايز تطبيق أماكن', 'places'],
  ['video player', 'video'],
  ['مشغل فيديو', 'video']
];

(async () => {
  const b = await pup.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'], headless: 'new' });
  let fail = 0;
  let LIST = APPS.concat(PRECEDENCE);
  const SEL = process.env.ONLY || '';
  if (SEL === 'prec') LIST = PRECEDENCE;
  else if (SEL === 'apps') LIST = APPS;
  /* ONLY takes a comma or space separated list, so the runner can run the fixtures in chunks and every call
     finishes inside the per-call limit. One browser per chunk: 36 fixtures in one browser exhausted this box
     and the tail of the run came back "Connection closed", which reads like a defect in the tree. */
  else if (SEL) { const sel = SEL.split(/[,\s]+/).filter(Boolean); LIST = LIST.filter(function (r) { const k = r[0] + ' ' + r[1]; return sel.some(function (x) { return k.indexOf(x) >= 0; }); }); }
  if (!LIST.length) { console.log('APP-TRIGGER GATE RED: ONLY="' + SEL + '" matched no fixture'); process.exit(1); }
  for (const [phrase, expect] of LIST) {
   try {
    const p = await b.newPage();
    await p.setViewport({ width: 390, height: 844 });
    await p.evaluateOnNewDocument(() => { try { localStorage.clear(); localStorage.setItem('forge-ui', JSON.stringify({ lang: 'ar', theme: 'dark' })); } catch (e) {} });
    await p.goto(U, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#cx', { timeout: 15000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 1200));
    await p.evaluate(x => { document.getElementById('cxin').value = x; document.getElementById('cxsend').click(); }, phrase);
    await new Promise(r => setTimeout(r, 2300));
    const got = await p.evaluate(() => {
      const d = document.getElementById('pv').contentDocument;
      return {
        kind: window.site && window.site.kind, tpl: window.site && window.site.tpl,
        ctl: d ? d.querySelectorAll('button,input,select,textarea').length : 0,
        text: d && d.body ? d.body.innerText.trim().length : 0,
        asked: /اسمه إيه/.test(document.body.innerText || '')
      };
    });
    const isApp = got.kind === 'app' && got.ctl >= 3 && got.text > 60;
    const ok = expect ? (got.tpl === expect) : !isApp;
    if (!ok) { fail++; console.log('FAIL ' + phrase + '  expected template ' + (expect || 'none (must say it cannot)') + '  got ' + (isApp ? 'template ' + got.tpl : 'no app') + ' (controls ' + got.ctl + ', text ' + got.text + ')'); }
    else console.log('PASS ' + phrase + '  -> ' + (isApp ? 'template ' + got.tpl + ', ' + got.ctl + ' controls, ' + got.text + ' chars' : 'no app built'));
    await p.close();
   } catch (e) { fail++; console.log('FAIL ' + phrase + '  crashed: ' + String(e.message || e).split('\n')[0].slice(0, 120)); }
  }
  await b.close();
  console.log(fail ? ('app-trigger gate failed: ' + fail + ' of ' + LIST.length) : ('app-trigger gate passed: ' + LIST.length + ' of ' + LIST.length));
  process.exit(fail ? 1 : 0);
})();
