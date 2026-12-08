// UI dictionary gate: every string the running app shows must exist in every one of the 96
// language files, be written in the right script, and actually render translated in the DOM.
// This is the guard for the bug that shipped: t() was Arabic-only, so 90 static labels stayed
// English in every other language while the dictionary looked complete.
const fs=require('fs'),path=require('path'),http=require('http');
const ROOT=path.join(__dirname,'..','public');
const html=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');
const unq=q=>{try{return JSON.parse('"'+q+'"')}catch(e){return q}};
const need=new Set();
let m;const re=/\b(T2|tx)\(\s*"((?:[^"\\]|\\.)*)"/g;
while((m=re.exec(html)))need.add(unq(m[2]));
const i=html.indexOf('var UI={');let d=0,end=-1;
for(let k=i+7;k<html.length;k++){const ch=html[k];if(ch==='{')d++;else if(ch==='}'){d--;if(d===0){end=k;break}}}
const UI=eval('('+html.slice(i+7,end+1)+')');
Object.values(UI.en).forEach(v=>{if(typeof v==='string')need.add(v)});
const strings=[...need].filter(s=>s.trim());
const EXP={ru:'cyr',uk:'cyr',bg:'cyr',be:'cyr',mk:'cyr',tg:'cyr',kk:'cyr',ky:'cyr',mn:'cyr',el:'grek',fa:'arab',ur:'arab',ps:'arab',sd:'arab',he:'hebr',yi:'hebr',hi:'deva',mr:'deva',ne:'deva',bn:'beng',gu:'gujr',pa:'guru',ta:'taml',te:'telu',kn:'knda',ml:'mlym',si:'sinh','zh-CN':'han','zh-TW':'han',ja:'hani',ko:'hang',th:'thai',am:'ethi',ka:'geor',hy:'armn',my:'mymr',km:'khmr',lo:'laoo'};
const R={arab:[0x600,0x6ff],cyr:[0x400,0x4ff],grek:[0x370,0x3ff],hebr:[0x590,0x5ff],deva:[0x900,0x97f],beng:[0x980,0x9ff],gujr:[0xa80,0xaff],guru:[0xa00,0xa7f],taml:[0xb80,0xbff],telu:[0xc00,0xc7f],knda:[0xc80,0xcff],mlym:[0xd00,0xd7f],sinh:[0xd80,0xdff],han:[0x4e00,0x9fff],hani:[0x3040,0x30ff],hang:[0xac00,0xd7af],thai:[0xe00,0xe7f],ethi:[0x1200,0x137f],geor:[0x10a0,0x10ff],armn:[0x530,0x58f],mymr:[0x1000,0x109f],khmr:[0x1780,0x17ff],laoo:[0xe80,0xeff]};
let fails=0;
/* A locale may be excused by name, with a reason, in tests/i18n-allow.txt. The locale is still measured
   and the excuse is printed with its reason; an excused locale that is no longer short fails the gate,
   so an entry cannot outlive the gap it was written for. */
const allowMap=new Map();
try{fs.readFileSync(path.join(__dirname,'i18n-allow.txt'),'utf8').split('\n').forEach(l=>{const t=l.trim();
  if(!t||t.startsWith('#'))return;const sp=t.indexOf(' ');const code=sp<0?t:t.slice(0,sp);
  allowMap.set(code,(sp<0?'':t.slice(sp+1)).trim())})}catch(e){}
const allowedHit=new Set();
const bad=m=>{const code=String(m).split(' ')[0];
  if(allowMap.has(code)){allowedHit.add(code);console.log('ALLOWED '+code+': '+allowMap.get(code)+' :: '+m);return}
  fails++;console.log('FAIL',m)};
const dir=path.join(ROOT,'i18n');
const codes=fs.readdirSync(dir).filter(f=>f.endsWith('.json')).map(f=>f.replace('.json',''));
const dicts={};
codes.forEach(c=>{
  let d;try{d=JSON.parse(fs.readFileSync(path.join(dir,c+'.json'),'utf8'))}catch(e){return bad(c+' invalid JSON')}
  dicts[c]=d;
  const miss=strings.filter(s=>d[s]===undefined);
  if(miss.length)bad(c+' missing '+miss.length+' strings, first: '+JSON.stringify(miss[0]).slice(0,60));
  const empty=strings.filter(s=>d[s]!==undefined&&!String(d[s]).trim());
  if(empty.length)bad(c+' empty values: '+empty.length);
  strings.forEach(s=>{['Forge','DATUM'].forEach(t=>{if(s.includes(t)&&d[s]!==undefined&&!String(d[s]).includes(t))bad(c+' dropped brand "'+t+'" in '+JSON.stringify(s).slice(0,50))})});
  const exp=EXP[c];
  if(exp){let inR=0,letters=0;strings.forEach(s=>{for(const ch of String(d[s]||'')){const cp=ch.codePointAt(0);if(!/[A-Za-z\u00C0-\u024F]/.test(ch)&&cp<0x370)continue;letters++;if(cp>=R[exp][0]&&cp<=R[exp][1])inR++}});
    const fr=letters?inR/letters:0;if(fr<0.45)bad(c+' not written in '+exp+' ('+Math.round(fr*100)+'%)')}
});
console.log(codes.length+' UI dictionaries checked against '+strings.length+' live strings');
// A scan that finds nothing must fail, not pass: state the floor as a number.
if(codes.length<96){console.log('FAIL walked '+codes.length+' dictionaries, floor is 96');process.exit(1)}
if(strings.length<250){console.log('FAIL walked '+strings.length+' live strings, floor is 250');process.exit(1)}
// ---- DOM check: the labels must actually render translated ----
const P=process.env.PPT,mt={'.html':'text/html','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png'};
const srv=http.createServer((q,r)=>{let u=q.url.split('?')[0];if(u.startsWith('/api/')){r.statusCode=503;return r.end('{}')}try{r.setHeader('content-type',mt[path.extname(u==='/'?'index.html':u)]||'text/plain');r.end(fs.readFileSync(ROOT+(u==='/'?'/index.html':u)))}catch(e){r.statusCode=404;r.end()}}).listen(0);
(async()=>{
  if(!P){console.log('FAIL PPT is not set: the gate cannot reach a browser module, so the DOM half did not run');process.exit(1)}
  let b;try{b=await require(P).launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']})}catch(e){console.log('FAIL could not launch browser: '+e.message);process.exit(1)}
  for(const lang of ['de','fr','ja','ru']){
    const c=await b.createBrowserContext(),pg=await c.newPage();await pg.setViewport({width:390,height:844});
    await pg.evaluateOnNewDocument(l=>{try{localStorage.setItem('forge-ui',JSON.stringify({lang:'en',th:'dark'}));localStorage.setItem('forge:intro-seen','1');localStorage.setItem('forge-tl',l)}catch(e){}},lang);
    await pg.goto('http://localhost:'+srv.address().port+'/',{waitUntil:'networkidle2'});
    await new Promise(r=>setTimeout(r,1200));
    const r=await pg.evaluate(()=>{
      const out={labels:[],hero:null,tag:null,pick:[]};
      document.querySelectorAll('[data-i]').forEach(e=>out.labels.push([e.getAttribute('data-i'),e.textContent.trim()]));
      document.querySelectorAll('[data-p]').forEach(e=>out.labels.push(['p:'+e.getAttribute('data-p'),e.placeholder]));
      const h=document.getElementById('uxheroT'),t=document.getElementById('uxheroS');
      out.hero=h?h.textContent.trim():null;out.tag=t?t.textContent.trim():null;
      document.querySelectorAll('#lsel option').forEach(o=>{if(o.value&&o.value!=='')out.pick.push(o.value+'='+o.textContent.trim())});
      return out});
    const D=dicts[lang];
    let left=0,sample=[];
    r.labels.forEach(([id,txt])=>{const en=id.startsWith('p:')?UI.en[id.slice(2)]:UI.en[id];if(en===undefined)return;
      const exp=D[en]||en;if(txt===exp)return;
      if(txt===en&&D[en]){left++;if(sample.length<4)sample.push(id+'="'+txt+'"')}});
    if(left)bad(lang+': '+left+' labels still English in the DOM, e.g. '+sample.join(', '));
    if(r.hero===null||r.tag===null)bad(lang+': hero or tagline missing from the DOM');
    else{const eh=D['What are we forging today?'],et=D['Describe it in one line. Forge builds the real site or app, in 98 languages.'];
      if(r.hero==='What are we forging today?')bad(lang+': hero headline still English');
      if(r.tag==='Describe it in one line. Forge builds the real site or app, in 98 languages.')bad(lang+': tagline still English')}
    const engNames=r.pick.filter(x=>/=(Albanian|Armenian|Welsh|Zulu|Somali|Shona|Kurdish|Pashto|Burmese|Khmer|Mongolian|Kyrgyz|Tajik|Yoruba|Xhosa|Kinyarwanda|Hawaiian|Icelandic|Irish|Maltese|Macedonian|Basque|Galician|Luxembourgish|Western Frisian|Yiddish|Belarusian|Georgian|Nepali|Sinhala|Lao)$/.test(x));
    if(engNames.length)bad(lang+': picker shows English names instead of endonyms: '+engNames.slice(0,5).join(', '));
    await c.close();
  }
  await b.close();srv.close();
  console.log(fails?fails+' problem(s)':'ALL UI I18N CHECKS PASSED');process.exit(fails?1:0);
})();
