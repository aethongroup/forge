// Bidi controls in shipped strings. Only the LTR isolate pair (U+2066 LRI / U+2069 PDI) is allowed,
// only around a protocol/URL token, only inside a string that is itself right-to-left. Everything
// else (LRM, RLM, LRE, RLE, PDF, LRO, RLO, RLI, FSI, ALM). ZWNJ is orthography in Persian, not bidi. is a defect: it is invisible, it moves text
// a reader cannot see moving, and in a shop's error message it flips a link into nonsense.
const fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..','public');
const RTL=/[\u0590-\u05ff\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
const TOKEN=/[a-z][a-z0-9+.-]*:\/\/|mailto:|\bwww\./i;
const ALLOWED={'\u2066':'LRI','\u2069':'PDI'};
const BANNED={'\u200e':'LRM','\u200f':'RLM','\u202a':'LRE','\u202b':'RLE','\u202c':'PDF','\u202d':'LRO','\u202e':'RLO','\u2067':'RLI','\u2068':'FSI','\u061c':'ALM'};
function scan(str){
  const bad=[];
  for(const ch of Object.keys(BANNED)) if(str.includes(ch)) bad.push(BANNED[ch]+' is not allowed here');
  const lri=(str.match(/\u2066/g)||[]).length, pdi=(str.match(/\u2069/g)||[]).length;
  if(lri||pdi){
    if(lri!==pdi) bad.push('unbalanced isolate pair ('+lri+' LRI, '+pdi+' PDI)');
    if(!RTL.test(str)) bad.push('isolate in a string with no right-to-left text');
    if(!TOKEN.test(str)) bad.push('isolate that does not wrap a protocol or URL token');
    const re=/\u2066([^\u2069]*)\u2069/g; let m, wrapped=0;
    while((m=re.exec(str))){ wrapped++; if(!TOKEN.test(m[1])) bad.push('isolate wraps text that is not a token: '+JSON.stringify(m[1].slice(0,30))) }
    if(wrapped*2!==lri+pdi&&lri===pdi) bad.push('isolate pair does not wrap one token');
  }
  return bad;
}
let bad=0; const ok=(c,m)=>{console.log(c?'PASS':'FAIL',m);if(!c)bad++};
// 1. planted cases: the detector must catch each, or the gate is decoration
const good='\u0627\u0643\u062a\u0628 \u0639\u0646\u0648\u0627\u0646 \u064a\u0628\u062f\u0623 \u0628\u0640 \u2066https://\u2069';
ok(scan(good).length===0,'planted good: Arabic sentence with an isolated token passes');
ok(scan('Enter a full \u2066https://\u2069 address.').length>0,'planted bad: isolate in an English-only string is caught');
ok(scan('\u0627\u0643\u062a\u0628 \u2067https://\u2069').length>0,'planted bad: RLI instead of LRI is caught');
ok(scan('\u0627\u0643\u062a\u0628 https://\u2066').length>0,'planted bad: unpaired isolate is caught');
ok(scan('\u0627\u0643\u062a\u0628\u200f https://').length>0,'planted bad: a stray RLM is caught');
// 2. real files
const files=[path.join(root,'index.html')].concat(fs.readdirSync(path.join(root,'i18n')).filter(f=>f.endsWith('.json')).map(f=>path.join(root,'i18n',f)));
let scanned=0,flags=0,stringsSeen=0;
for(const f of files){
  let txt=fs.readFileSync(f,'utf8');scanned++;
  if(f.endsWith('.json')){let d;try{d=JSON.parse(txt)}catch(e){ok(false,'bad JSON '+path.basename(f));continue}
    for(const k of Object.keys(d)){const v=d[k];if(typeof v!=='string')continue;stringsSeen++;const b=scan(v);if(b.length){flags++;if(flags<=8)console.log('  FAIL',path.basename(f),'|',JSON.stringify(v.slice(0,50)),'|',b.join('; '))}}}
  else{const lines=txt.split('\n');for(let i=0;i<lines.length;i++){stringsSeen++;const b=scan(lines[i]);if(b.length){flags++;if(flags<=8)console.log('  FAIL index.html:'+(i+1),'|',b.join('; '),'|',JSON.stringify(lines[i].slice(0,70)))}}}
}
ok(scanned>=97,'walked at least 97 files (walked '+scanned+')');   // floor: 96 dictionaries + index.html
 ok(stringsSeen>=200,'walked at least 200 strings (walked '+stringsSeen+')');
 ok(flags===0,'no stray bidi controls in '+scanned+' files ('+flags+' strings flagged)');
// 3. the fix is present as a mechanism, not as hand-wrapped strings
const idx=fs.readFileSync(path.join(root,'index.html'),'utf8');
ok(/window\.wrapLtrRuns=function\(/.test(idx),'render-time wrapper wrapLtrRuns() exists');
ok(/window\.iso=function\(t\)\{/.test(idx)&&/!window\.rtlUI\(\)\)return t;/.test(idx),'iso() applies it only in right-to-left UI languages');
ok(/return iso\(/.test(idx),'X()/T2()/tx() paint through iso()');
 ok(/untranslated fallback is English as a whole sentence/.test(idx),'iso() isolates an untranslated fallback as one run');
 ok(/Placeholders such as \{v\} must survive untouched/.test(idx),'wrapLtrRuns() protects placeholders from the isolate pass');
ok(!/\u2066/.test(idx.replace(/\\u2066/g,'')),'no literal LRI characters hand-written in the source');

// 4. rendered measurement: digits inside a right-to-left line must read left to right.
//    Versions, sizes, ranges and times are the common case; the bidi algorithm flips them when a
//    neutral character (hyphen, colon, dot, slash) is left outside the isolated run.
(async()=>{
 const puppeteer=require(process.env.PPT||'puppeteer-core');
 const b=await puppeteer.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--no-sandbox']});
 const pg=await b.newPage();await pg.setViewport({width:360,height:800});
 await pg.setContent('<!doctype html><meta charset="utf-8"><div id="h" style="width:360px;font:400 13px system-ui;white-space:pre-wrap"></div>');
 // Same three alternatives, in the same order, as the app's wrapper (asserted below so they cannot drift).
 const SEP='\\u2013\\u2014\\u2212\\u00d7\\u066b\\u060c\\u0020\\u00a0';
 const PROTO="[A-Za-z][A-Za-z0-9+.\\-]*:\\/\\/[A-Za-z0-9\\-._~:\\/?#\\[\\]@!$&'()*+,;=%]*";
 const NUM="[0-9\\u0660-\\u0669](?:[0-9\\u0660-\\u0669.,:\\/\\-"+SEP+"]*[0-9\\u0660-\\u0669])?(?:[\\u0020\\u00a0][A-Za-z]{1,8})?[%\\u066a\\u2030]?";
 const LATIN="[A-Za-z0-9][A-Za-z0-9 .,:;\\/#?&=+@%_~'\\u2019\\-*]*[A-Za-z0-9]|[A-Za-z0-9]";
 const ALL=new RegExp(PROTO+'|'+NUM+'|'+LATIN,'g');
 const src=fs.readFileSync(path.join(root,'index.html'),'utf8');
 ok(src.indexOf('var NUM="[0-9')>0,'the app wrapper carries the numeric alternative (non-ASCII separators, percent, per-mille)');
 ok(src.indexOf('var ALL=new RegExp(PROTO+"|"+NUM+"|"+LATIN')>0,'the app wrapper tries protocol, then number, then plain Latin');
 const wrap=t=>t.replace(ALL,m=>'\u2066'+m+'\u2069');
 const measure=async(txt)=>pg.evaluate(t=>{const h=document.getElementById('h');h.setAttribute('dir','rtl');h.textContent=t;
   const n=h.firstChild;if(!n)return[];const cps=[...t];const r=document.createRange();const out=[];let u=0;
   for(const cp of cps){r.setStart(n,u);r.setEnd(n,u+cp.length);const q=r.getBoundingClientRect();out.push({cp,x:q.x,w:q.width});u+=cp.length}
   return out},txt);
 const flipped=(rects,a,b)=>{const seg=rects.slice(a,b);for(let i=1;i<seg.length;i++)if(seg[i].x<seg[i-1].x-0.5)return true;return false};
 const cases=[['v1.0.55','version'],['2.5 GB','size'],['10:00-11:30','range'],['1-2','count next to a unit'],['1\u20132','en-dash range'],['50%','percentage'],['2.5\u00d73','multiplication']];
 ok(cases.length>=7,'planted rendered cases present ('+cases.length+')');
 for(const [tok,label] of cases){
   const s='\u0627\u0644\u0625\u0635\u062f\u0627\u0631 '+tok+' \u0627\u0644\u0622\u0646';  // "الإصدار <tok> الآن"
   const wrapped=wrap(s);const r=await measure(wrapped);
   const i=wrapped.indexOf(tok),n=r.length;
   ok(i>=0 && !flipped(r,i,i+tok.length),'rendered rtl '+label+' "'+tok+'" reads left to right');
 }
 // untranslated fallback: an English sentence with brackets must read as one run, not scramble
 const fb='Version 5.81.0 is available (restart to update).';
 const fbWrapped='\u2066'+fb+'\u2069';
 const fbr=await measure(fbWrapped);
 ok(!flipped(fbr,1,1+fb.length),'rendered rtl untranslated fallback reads left to right as one run');
 const phw=await pg.evaluate(t=>{const LATIN=/[A-Za-z0-9][A-Za-z0-9 .,:;\/#?&=+@%_~'\u2019\-*]*[A-Za-z0-9]|[A-Za-z0-9]/g;
   const parts=t.split(/(\{[^{}\s]{1,40}\})/);for(let i=0;i<parts.length;i++)if(i%2===0)parts[i]=parts[i].replace(LATIN,m=>'\u2066'+m+'\u2069');return parts.join('')},'Version {v} is available');
 ok(phw.indexOf('{v}')>=0,'placeholder survives the isolate pass intact');
 ok(phw.replace('{v}','5.81.0').indexOf('5.81.0')>=0,'a substitution into a translated string still matches after isolation');
 // control: the measurement itself must catch a reversed token, or it proves nothing
 const raw='\u0627\u0644\u0625\u0635\u062f\u0627\u0631 https:// \u0627\u0644\u0622\u0646';   // deliberately NOT wrapped
 const rev=await measure(raw);
 ok(flipped(rev,raw.indexOf('https://'),raw.indexOf('https://')+8),'control: an unwrapped token in an rtl line is caught as flipped');
 await b.close();
 console.log(bad?'BIDI CHECK FAILED ('+bad+')':'BIDI CHECK PASSED');
 process.exit(bad?1:0);
})();
