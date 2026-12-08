/* Trigger-keyword collision gate.
   Rule (parent, 11:19): one word inside another is a whole class, not one case. The water trigger's "مية"
   matched inside "يومية", so "يومية المبيعات" built the water app instead of the sales log. Every Arabic
   keyword in APPRX is now tested as a substring of every word in a corpus of real Arabic words taken from
   the product's own dictionaries plus a list of common Egyptian words. A hit is allowed only when it is the
   same word carrying a clitic (المهام, مهامك) or when it is on the REVIEWED list below with a reason.
   A new keyword that lands inside an existing word fails here instead of silently building the wrong app. */
const fs = require('fs');
const ROOT = process.argv[2] || process.env.ROOT || (__dirname + '/..');
const html = fs.readFileSync(ROOT + '/public/index.html', 'utf8');
const m = html.match(/var APPRX=\[([\s\S]*?)\];/);
if (!m) { console.log('FAIL cannot find APPRX in public/index.html'); process.exit(1); }
const APPRX = eval('[' + m[1] + ']');
const strip = w => w.replace(/[\u064B-\u0652\u0670]/g, '');
/* a word that is the keyword with a prefix or a possessive/plural ending is the same word, not a collision */
function sameWord(word, kw) {
  const W = strip(word), K = strip(kw);
  const pre = ['وال', 'بال', 'كال', 'فال', 'لل', 'ال', 'و', 'ف', 'ب', 'ل', 'ك'];
  const suf = ['ات', 'ين', 'ون', 'ها', 'هم', 'كم', 'نا', 'ك', 'ه', 'ي', 'ة', 'ت'];
  let bases = [W];
  for (const p of pre) if (W.startsWith(p) && W.length > p.length + 1) bases.push(W.slice(p.length));
  for (const b of bases.slice()) for (const s of suf) if (b.endsWith(s) && b.length > s.length + 1) bases.push(b.slice(0, -s.length));
  return bases.some(b => b === K);
}
/* Reviewed, with the reason. Same meaning is allowed; a different word is not. */
const REVIEWED = {
  'فيديو|فيديوهات': 'same meaning, plural of video',
  'حجز|احجز': 'same meaning, imperative of the same verb',
  'حجز|تحجز': 'same meaning, you book',
  'سبحة|مسبحة': 'same object, prayer beads'
};
const HAND = ('شغل شغلي الشغل يومية يوميه يوميات ميه مياه ماية موية مبيعات بيع مشتريات محل محلي دكان متجر مهام مهمة مهامك ملاحظات ملاحظة نوتس دفتر دفاتر تليفونات تليفون عنوان عناوين عداد عدادات عادة عادات مصاريف مصروف مصروفات ميزانية فاتورة فواتير حجز حجوزات مواعيد ميعاد حضور غياب درجات درجة نتايج نتائج طلاب طالب مؤقت موقت تايمر ساعة إيقاف تنازلي بطاقات بطاقة كارد كروت اختبار اختبارات كويز مخزون جرد تسوق قائمة قايمة محول تحويل وحدات وحدة قياس قياسات فيديو فيديوهات مشغل تشغيل أماكن مكان خرايط خريطة مواقع موقع فريق فريقك طاقم طقم طلب طلبات اوردر أوردر نموذج فورم سجل سجلات تقسيط أقساط اقساط قسط بومودورو تركيز استراحة راحة شرب شربت ماء ملابس محلات شركة شركات مبيعاتك مبيعاتي مبيعاتنا مواد بناء ساحة مخزن مورد طوب أسمنت اسمنت حديد تسليح سيراميك مقاولات الكمية تعليمية أكاديمية الإعدادات إعدادات والمساحة مساحة المهام مهامي مهماتي').split(/\s+/);
function flat(o, out) { if (o && typeof o === 'object') { for (const k in o) flat(o[k], out); } else if (typeof o === 'string') out.push(o); return out; }
const texts = [];
for (const f of ['/public/i18n/ar.json', '/public/i18n/apps/ar.json']) { try { flat(JSON.parse(fs.readFileSync(ROOT + f, 'utf8')), texts); } catch (e) {} }
for (const s of html.match(/[\u0600-\u06FF][\u0600-\u06FF\s\u060C\u061B\u061F.,:!?()"'\/-]{2,}/g) || []) texts.push(s);
const corpus = new Set();
const addWords = t => { for (const w of String(t).split(/[^\u0600-\u06FF\u0650-\u0652]+/)) { const x = strip(w).replace(/[\u060C\u061B\u061F]/g, ''); if (x.length >= 3) corpus.add(x); } };
for (const t of texts) addWords(t);
for (const w of HAND) if (w.length >= 3) corpus.add(w);
const words = [...corpus];
let fail = 0;
const chk = (ok, msg) => { if (ok) console.log('PASS ' + msg); else { console.log('FAIL ' + msg); fail++; } };
/* floor: the corpus must be big enough that a green run means something */
chk(words.length >= 1000, 'corpus has at least 1000 words (' + words.length + ')');
let kws = 0, singles = 0, skipped = 0;
const hits = [];
for (const [name, re] of APPRX) {
  for (const alt of re.source.split('|')) {
    if (!/[\u0600-\u06FF]/.test(alt)) continue;
    kws++;
    /* test the alternative AS WRITTEN, so a lookbehind that blocks the collision is respected here too */
    let rx; try { rx = new RegExp(alt, 'i'); } catch (e) { skipped++; continue; }
    const kw = strip(alt.replace(/\\b|\(\?<![^)]*\)|\^|\$|\\/g, ''));
    if (!kw || /\s/.test(kw)) continue;
    singles++;
    for (const w of words) {
      if (w === kw || !w.includes(kw)) continue;
      if (sameWord(w, kw)) continue;
      if (!rx.test(w)) continue;
      const key = kw + '|' + w;
      if (REVIEWED[key]) continue;
      hits.push(name + ' ' + key);
    }
  }
}
chk(kws >= 100, 'at least 100 Arabic keyword alternatives in APPRX (' + kws + ', ' + singles + ' of them single words tested against the corpus)');
chk(hits.length === 0, 'no keyword lands inside a different word' + (hits.length ? ' - ' + hits.length + ' unlisted: ' + hits.slice(0, 12).join(', ') : ' (' + singles + ' single-word keywords x ' + words.length + ' corpus words)'));
/* the reviewed list may only shrink on its own: every entry must still collide, or it is stale */
let stale = 0;
for (const key of Object.keys(REVIEWED)) {
  const kw = key.split('|')[0], w = key.split('|')[1];
  const any = APPRX.some(([, re]) => new RegExp(re.source.replace(/(\(\?<![^)]*\)|\\b)/g, ''), 'i').source.split('|').some(a => strip(a) === kw));
  if (!any || !w.includes(kw)) { console.log('STALE reviewed entry, remove it: ' + key); stale++; }
}
chk(stale === 0, 'every reviewed collision is still real (' + Object.keys(REVIEWED).length + ' reviewed)');
if (skipped) console.log('note: ' + skipped + ' alternatives are grouped patterns split on "|" and cannot be read as one keyword; they are context patterns (word + a nearby word), not bare keywords');
console.log(fail ? ('keyword collision gate failed: ' + fail) : 'keyword collision gate passed');
process.exit(fail ? 1 : 0);
