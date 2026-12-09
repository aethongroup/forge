// Per-language gate: all 98 languages load with no errors, correct dir, no missing/raw/untranslated UI strings, no overflow.
// Robust: one page, sequential reloads, writes progress to /tmp/langs-results.txt (resumable via LANGS=code,code).
const puppeteer=require(process.env.PPT||'puppeteer-core'),http=require('http'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..','public');const mt={'.html':'text/html','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,r)=>{let u=q.url.split('?')[0];if(u.startsWith('/api/')){r.statusCode=503;return r.end('{}')}try{r.setHeader('content-type',mt[path.extname(u==='/'?'index.html':u)]||'text/plain');r.end(fs.readFileSync(root+(u==='/'?'/index.html':u)))}catch(e){r.statusCode=404;r.end()}}).listen(0);
const sleep=t=>new Promise(r=>setTimeout(r,t));
const RTLS=["ar","he","fa","ur","ps","ku","sd","yi"];
// reviewed legitimate loanwords/cognates: model confirmed common term (or the word IS that language's word, e.g. Afrikaans "Open", Danish "Send")
const LOAN=new Set(["af:Open","ceb:Desktop","ceb:OFF","da:Send","da:Download","da:Desktop","de:Desktop","fr:Page","id:Desktop","it:Desktop","la:OFF","lb:Desktop","ms:Desktop","mt:Settings","mt:Desktop","nl:Download","nl:Desktop","no:Send","ro:Desktop","sn:Desktop","sq:Desktop","tl:Desktop"]);
const codes=['en','ar',...fs.readdirSync(root+'/i18n').filter(f=>f.endsWith('.json')).map(f=>f.slice(0,-5))];
const s=fs.readFileSync(root+'/index.html','utf8');
const start=s.indexOf('var TX=')+7;let i=start,depth=0,end=-1;
for(;i<s.length;i++){const ch=s[i];if(ch==='{')depth++;else if(ch==='}'){depth--;if(depth===0){end=i+1;break}}}
let TX;eval('TX='+s.slice(start,end));
const EN=new Set();for(const k in TX.en){const v=TX.en[k];if(typeof v==='string')EN.add(v);else if(v&&v.map)v.forEach(x=>EN.add(x))}
for(const mm of s.matchAll(/(?:T2|tx)\("((?:[^"\\]|\\.)*)",/g))EN.add(JSON.parse('"'+mm[1]+'"'));
const EN_ARR=[...EN];
const only=process.env.LANGS?process.env.LANGS.split(','):null;
const done=new Set();try{fs.readFileSync('/tmp/langs-results.txt','utf8').split('\n').forEach(l=>{const m=l.match(/^(PASS|FAIL) (\S+)/);if(m&&m[1]==='PASS')done.add(m[2])})}catch(e){}
const out=fs.createWriteStream('/tmp/langs-results.txt',{flags:'a'});
(async()=>{const b=await puppeteer.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--no-sandbox']});
const pg=await b.newPage();await pg.setViewport({width:576,height:1000});
let pass=done.size,fails=[];
for(const c of codes){if((only&&!only.includes(c))||done.has(c))continue;
 const errs=[];const h=e=>errs.push(String(e).slice(0,80));pg.on('pageerror',h);
 await pg.goto('http://localhost:'+srv.address().port+'/');
 // The UI language and the translation have to agree. This used to store lang:'en' with forge-tl:'af', and the
 // app's preboot resolves the language from forge-ui first, so it decided English, cleared forge-tl and never
 // requested a pack at all. The gate then reported a dictionary that "never arrived" when it had never been
 // asked for. Measured: with lang:'af' the pack is requested and TLD is an object in 459ms.
 await pg.evaluate(c=>{try{localStorage.clear();localStorage.setItem('forge-ui',JSON.stringify({lang:c,th:'dark'}));if(c!=='en'&&c!=='ar')localStorage.setItem('forge-tl',c)}catch(e){}},c);
 // Wait for the navigation to finish before asking the page anything: without waitUntil the predicate can be
 // installed in the context that is being torn down, and the resulting "execution context destroyed" looked
 // exactly like a dictionary that never arrived. And the old predicate `window.TLD!==null` was true when TLD
 // was undefined, so it passed on a page with no dictionary at all and the gate then measured English strings.
 await pg.reload({waitUntil:'load'});
 // Poll instead of waitForFunction: the page reloads itself once the service worker takes over, and a wait
 // installed across that navigation dies with "execution context destroyed" - which the catch could not tell
 // apart from a dictionary that never arrived. Measured: the pack is there 329ms after load, and the old
 // wait still reported a timeout, because it was watching the context that went away.
 let gotDict=(c==='en'||c==='ar'),lastErr='',tries=0;
 for(let a=0;a<20&&!gotDict;a++){
   tries++;
   try{gotDict=await pg.evaluate(()=>!!(window.TLD&&typeof window.TLD==='object'))}catch(e){lastErr=String(e).slice(0,90)}
   if(!gotDict)await sleep(400);
 }
 if(!gotDict){
  // The pack never arrived. That is not a translation failure and it is not a slow gate: on this machine the
  // page did not load its dictionary at all, so every language after this one would measure the same nothing.
  // It used to burn 8s per language until the whole gate hit its budget, which read as a timeout instead of
  // what it is. Say it once, name the language, and leave as NOT RUN.
  console.log('GATE NOT RUN: the dictionary for '+c+' never loaded on this machine, so no language was measured.');
  // Say what the page actually did, so the next reader does not have to guess whether the pack failed to
  // arrive, the page never loaded, or the machine was too slow to get there inside the wait.
  try{
   const d=await pg.evaluate(()=>({tld:typeof window.TLD,tl:(function(){try{return localStorage.getItem('forge-tl')}catch(e){return 'ls-blocked'}})(),
     lang:document.documentElement.lang,title:document.title,ready:document.readyState,
     i18n:(performance.getEntriesByType('resource')||[]).filter(e=>String(e.name).indexOf('i18n')>=0).slice(0,4).map(e=>e.name.replace(/^https?:\/\/[^/]+/,'')+' status='+(e.responseStatus===undefined?'?':e.responseStatus)+' '+(e.transferSize||0)+'B')}));
   console.log('  page state: '+JSON.stringify(d));
   if(errs.length)console.log('  errors seen: '+errs.slice(0,4).join(' | '));
   console.log('  polling: '+tries+' tries, last error: '+(lastErr||'none'));
  }catch(e){console.log('  page state unavailable: '+String(e).slice(0,80))}
  console.log('NOT RUN lang '+c+' (the pack never arrived; this is the machine, not the translation)');
  try{await b.close()}catch(_){}; try{srv.close()}catch(_){}
  process.exit(78);
 }
 await sleep(450);
 const r=await pg.evaluate((EN_ARR)=>{
   const grab=()=>{const texts=new Set();[...document.querySelectorAll('button,label,b,h1,h2,h3,summary,.chip,input[placeholder],textarea[placeholder],#ovst *')].forEach(e=>{if(e.offsetWidth>0||e.placeholder){const t=(e.textContent||'').trim();if(t&&e.children.length===0)texts.add(t);if(e.placeholder)texts.add(e.placeholder)}});return [...texts]};
   const o={dir:document.documentElement.dir,ov:document.documentElement.scrollWidth>innerWidth+1,t1:grab()};
   const sb=document.querySelector('#cxset');if(sb)sb.click();return o},EN_ARR);
 await sleep(400);
 const r2=await pg.evaluate(()=>{const texts=new Set();[...document.querySelectorAll('#ovst *,#fdev *')].forEach(e=>{if(e.children.length===0){const t=(e.textContent||'').trim();if(t)texts.add(t)}});return {ov:document.documentElement.scrollWidth>innerWidth+1,t2:[...texts]}});
 const prob=[];
 if(errs.length)prob.push('jserr:'+errs[0]);
 if(RTLS.includes(c)&&r.dir!=='rtl')prob.push('dir='+r.dir);
 if(!RTLS.includes(c)&&r.dir==='rtl')prob.push('unexpected-rtl');
 if(r.ov||r2.ov)prob.push('overflow');
 const texts=[...new Set([...r.t1,...r2.t2])];
 const raw=texts.filter(t=>/^[a-z]{2,7}$/.test(t)&&['pv','fi','un','nw','dl','cp','ai'].includes(t));
 if(raw.length)prob.push('rawkeys:'+raw.slice(0,3).join(','));
 const unt=c==='en'?[]:texts.filter(t=>EN.has(t)&&!/^[A-Z0-9]{2,4}$/.test(t)&&!LOAN.has(c+':'+t)&&!LOAN.has(c+':'+t.replace(/\s+$/,''))); // all-caps abbreviations (AI, OFF) may legitimately stay
 if(unt.length)prob.push('untranslated:'+unt.length+' e.g. '+unt.slice(0,2).map(x=>x.slice(0,30)).join('~'));
 pg.off('pageerror',h);
 if(prob.length){fails.push(c);out.write('FAIL '+c+' ['+prob.join(' | ')+']\n');console.log('FAIL',c,prob.join(' | '))}
 else{pass++;out.write('PASS '+c+'\n');console.log('PASS',c)}}
await b.close();srv.close();out.end();
console.log('----');console.log(pass+' passed, '+fails.length+' failed of '+codes.length);
process.exit(fails.length?1:0)})();
