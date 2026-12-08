// No default-theme flash: the saved theme must be on the root element at the first painted frame.
const p=require(process.env.PPT||'puppeteer-core');
const BASE=process.env.BASE||'https://aethonforge.pages.dev/';
const sleep=t=>new Promise(r=>setTimeout(r,t));
let fails=0;const ok=(c,m)=>{console.log(c?'PASS':'FAIL',m);if(!c)fails++};
const SAMPLER=`(function(){window.__th=[];function s(){var d=document.documentElement;var bg='';try{bg=getComputedStyle(d).backgroundColor}catch(e){}
 window.__th.push({t:Math.round(performance.now()),th:d.getAttribute('data-th'),bg:bg});if(window.__th.length<400)requestAnimationFrame(s)}
 requestAnimationFrame(s)})();`;
(async()=>{
const b=await p.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
for(const [label,saved,want,wantDir] of [['cold load, saved light','light','light','ltr'],['reload, saved dark','dark','dark','ltr'],['cold load, saved light + Arabic','light','light','rtl']]){
 const c=await b.createBrowserContext();const pg=await c.newPage();await pg.setViewport({width:390,height:844});
 const errs=[];pg.on('pageerror',e=>errs.push(String(e).slice(0,120)));
 const lg=wantDir==='rtl'?'ar':'en';
 await pg.evaluateOnNewDocument((s,l)=>{try{localStorage.setItem('forge-ui',JSON.stringify({lang:l,th:s}));localStorage.setItem('forge:intro-seen','1')}catch(e){}},saved,lg);
 await pg.evaluateOnNewDocument(SAMPLER);
 await pg.goto(BASE,{waitUntil:'networkidle2',timeout:60000});
 await sleep(1200);
 if(label.startsWith('reload')){await pg.reload({waitUntil:'networkidle2'});await sleep(1200)}
 const s=await pg.evaluate(()=>(window.__th||[]).slice(0,12));
 const first=s[0]||{};const wrong=s.filter(x=>x.th!==want);
 ok(first.th===want,`${label}: first sampled frame is ${first.th} (want ${want}, t=${first.t}ms)`);
 ok(wrong.length===0,`${label}: no frame showed another theme (${s.length} sampled, ${wrong.length} wrong)`);
 const root=await pg.evaluate(()=>document.documentElement.getAttribute('data-th'));
 ok(root===want,`${label}: root ends on ${root}`);
 const dir0=await pg.evaluate(()=>document.documentElement.getAttribute('dir'));
 ok(dir0===wantDir,`${label}: direction is ${dir0} (want ${wantDir})`);
 ok(errs.length===0,`${label}: no JS errors ${errs[0]||''}`);
 console.log('   first frames:',JSON.stringify(s.slice(0,4)));
 await c.close();
}
console.log(fails?'THEME FLASH CHECK FAILED':'THEME FLASH CHECK PASSED');
await b.close();process.exit(fails?1:0)})();
