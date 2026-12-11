const chips = [...document.querySelectorAll('.chip')];
const info = (el) => ({ tag: el.tagName.toLowerCase(), id: el.id || '', cls: [...el.classList], attrs: Object.fromEntries([...el.attributes].filter(a => a.name !== 'class' && a.name !== 'id').map(a => [a.name, a.value])) });
const chains = chips.map(c => { const p = []; let e = c; while (e && e.nodeType === 1) { p.unshift(info(e)); e = e.parentElement; } return p; });
const labels = chips.map((c, i) => c.id || ((c.parentElement && c.parentElement.id) ? c.parentElement.id + '>chip' : 'chip') + '#' + i);
const inline = chips.map(c => c.getAttribute('style') || '');
const strip = (s) => s.replace(/::?(before|after)\b/g, '');
const sheets = [];
for (const sheet of document.styleSheets) { let l; try { l = sheet.cssRules } catch (e) { continue } sheets.push([sheet, l]); }
const rules = [];
const states = ['normal','on','disabled'];
const masks = { normal: [], on: [], disabled: [] };
for (const [sheet, list] of sheets) {
  const walk = (l, media) => { for (const r of l) {
    if (r.type === 4) { walk(r.cssRules, (media ? media + ' and ' : '') + r.conditionText); continue; }
    if (!r.selectorText) continue;
    rules.push({ i: rules.length, sheet: sheet.href ? sheet.href.split('/').pop() : ((sheet.ownerNode && sheet.ownerNode.id) || 'style'), media: media || '', mediaApplies: media ? matchMedia(media).matches : true, sel: r.selectorText, css: r.style.cssText });
  } };
  walk(list, '');
}
for (const state of states) {
  const saved = chips.map(c => [c.className, c.hasAttribute('disabled')]);
  chips.forEach(c => { if (state==='on') c.classList.add('on'); if (state==='disabled') c.setAttribute('disabled',''); });
  masks[state] = rules.map(r => { try { const sel = strip(r.sel); return chips.map(c => c.matches(sel) ? '1' : '0').join(''); } catch (e) { return 'x'.repeat(chips.length); } });
  chips.forEach((c,i) => { c.className = saved[i][0]; if (!saved[i][1]) c.removeAttribute('disabled'); });
}
const keep = [];
for (let i = 0; i < rules.length; i++) {
  if (!/1/.test(masks.normal[i] + masks.on[i] + masks.disabled[i])) continue;
  keep.push(Object.assign({}, rules[i], { maskNormal: masks.normal[i], maskOn: masks.on[i], maskDisabled: masks.disabled[i] }));
}
const props = [...new Set(keep.flatMap(r => r.css.split(';').map(d => d.split(':')[0].trim().toLowerCase()).filter(Boolean)))].sort();
const observed = {};
for (const state of states) {
  const saved = chips.map(c => [c.className, c.hasAttribute('disabled')]);
  chips.forEach(c => { if (state==='on') c.classList.add('on'); if (state==='disabled') c.setAttribute('disabled',''); });
  observed[state] = chips.map(c => { const cs = getComputedStyle(c); const o = {}; props.forEach(p => o[p] = cs.getPropertyValue(p)); return o; });
  chips.forEach((c,i) => { c.className = saved[i][0]; if (!saved[i][1]) c.removeAttribute('disabled'); });
}
return { build: (document.querySelector('meta[name=build]')||{}).content, labels, chains, inline, rules: keep, props, observed, dropped: rules.length - keep.length };
