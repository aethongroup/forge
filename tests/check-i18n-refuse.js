/* Every refusal the applier has must fire on a planted case, and a good translation must pass. A refusal
   nobody has seen fire is a comment, not a check. */
const { refusals, leftoverReport } = require('../scripts/i18n-apply.js');
const cases = [
  ['echo', 'ar', 'Settings', 'Settings'],
  ['empty', 'ar', 'Settings', '   '],
  ['placeholder set', 'ar', 'Delete {n} files?', 'احذف الملفات؟'],
  ['placeholder set', 'ar', 'Delete {n} files?', 'احذف {m} ملفات؟'],
  ['U+FFFD', 'ar', 'Settings', 'الإعدادا\uFFFDت'],
  ['placeholder text', 'ar', 'Settings', 'TODO'],
  ['placeholder text', 'ar', 'Settings', 'undefined'],
  ['wrong script', 'ar', 'Settings', 'Settings zu'],
  ['wrong script', 'gu', 'Settings', 'సెట్టింగ్‌లు']
];
let fail = 0;
for (const [label, lang, key, value] of cases) {
  const r = refusals(lang, key, value);
  const hit = r.some(x => x.toLowerCase().indexOf(label.split(' ')[0].toLowerCase()) >= 0) || (label === 'placeholder set' && r.some(x => /placeholder set differs/.test(x)));
  if (hit) console.log('PASS refuses ' + label + ': ' + String(value).slice(0, 24) + ' -> ' + r[0]);
  else { console.log('FAIL did not refuse ' + label + ' (' + JSON.stringify(value) + '): ' + JSON.stringify(r)); fail++; }
}
const good = [['ar', 'Settings', 'الإعدادات'], ['fr', 'Settings', 'Paramètres'], ['ar', 'Open {n} files', 'افتح {n} ملفات'], ['ar', 'Forge AI', 'Forge AI']];
for (const [lang, key, value] of good) {
  const r = refusals(lang, key, value);
  if (r.length === 0) console.log('PASS accepts ' + lang + ': ' + value.slice(0, 24));
  else { console.log('FAIL refused a good value ' + lang + ' ' + value + ': ' + r.join('; ')); fail++; }
}
/* the universal-token rule must credit a key identical in >=60% of languages and count one below it */
const dicts = {
  en: { AI: 'AI', Settings: 'Settings', Mixed: 'Mixed', Rare: 'Rare' },
  ar: { AI: 'AI', Settings: 'الإعدادات', Mixed: 'Mixed', Rare: 'نادر' },
  fr: { AI: 'AI', Settings: 'Paramètres', Mixed: 'Mélangé', Rare: 'Rare' },
  de: { AI: 'AI', Settings: 'Einstellungen', Mixed: 'Gemischt', Rare: 'Selten' },
  es: { AI: 'AI', Settings: 'Ajustes', Mixed: 'Mezclado', Rare: 'Raro' }
};
const rep = leftoverReport(dicts);
const uni = rep.universalSet || [];
if (uni.indexOf('AI') >= 0) console.log('PASS universal token credited: AI (identical in 5 of 5)');
else { console.log('FAIL AI was not credited as universal: ' + JSON.stringify(uni)); fail++; }
if (uni.indexOf('Rare') < 0) console.log('PASS below the 60% line is not universal: Rare (identical in 1 of 5)');
else { console.log('FAIL Rare was wrongly credited as universal'); fail++; }
const arRow = rep.find(r => r.lang === 'ar');
if (arRow && arRow.identical === 1 && arRow.raw === 2) console.log('PASS ar counts 1 real leftover (Mixed), raw 2, 1 universal');
else { console.log('FAIL ar row wrong: ' + JSON.stringify(arRow)); fail++; }
if (fail) { console.log('i18n refusal gate failed'); process.exit(1); }
console.log('i18n refusal gate passed (' + cases.length + ' refusals, ' + good.length + ' acceptances)');
