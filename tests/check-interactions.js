// Post-rename interaction check: the launch film and the sign-in panel are the two things a
// copy sweep can silently break. Runs against BASE (default: the live site).
const p=require(process.env.PPT||'puppeteer-core');
const BASE=process.env.BASE||'https://aethonforge.pages.dev/';
const sleep=t=>new Promise(r=>setTimeout(r,t));
let fails=0;const ok=(c,m)=>{console.log(c?'PASS':'FAIL',m);if(!c)fails++};
(async()=>{
const b=await p.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
const c=await b.createBrowserContext();const pg=await c.newPage();await pg.setViewport({width:390,height:844});
const errs=[];const reqs=[];pg.on('pageerror',e=>errs.push(String(e).slice(0,140)));pg.on('request',r=>reqs.push(r.url()));
await pg.goto(BASE,{waitUntil:'domcontentloaded',timeout:60000});
await pg.evaluate(()=>{localStorage.clear();localStorage.setItem('forge-ui',JSON.stringify({lang:'en',th:'dark'}))});
await pg.goto(BASE,{waitUntil:'networkidle2',timeout:60000});
const film=await pg.evaluate(()=>{const el=document.querySelector('#cxsplash,#cxtop,#cxfilm,.splash,.film');return el?{id:el.id||el.className,vis:getComputedStyle(el).display!=='none'}:null});
ok(!!film,'launch surface present on first paint: '+JSON.stringify(film));
let top=false;
for(let i=0;i<10;i++){await pg.mouse.click(195,780);await sleep(500);top=await pg.evaluate(()=>{const t=document.getElementById('cxtop');return !!t&&t.getBoundingClientRect().height>0});if(top)break}
ok(top,'app becomes usable after the launch film');
const before=errs.length;
await pg.evaluate(()=>{const b=document.getElementById('cxacct');if(b)b.click()});
await sleep(6000);
const auth=await pg.evaluate(()=>({global:typeof window.AethonAuth!=='undefined',modal:!!document.querySelector('.aam,.ambk,.amd')}));
const scriptReq=reqs.some(u=>/auth-modal/.test(u));
ok(auth.global||auth.modal||scriptReq,'sign-in path ran: global='+auth.global+' modal='+auth.modal+' scriptRequested='+scriptReq);
ok(errs.length===before,'no JS errors from sign-in: '+(errs[before]||''));
await pg.evaluate(()=>{const t=document.querySelector('#cxin');t.value='a todo app';t.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))});
await sleep(6000);
ok(await pg.evaluate(()=>!!site),'builder still works after the sign-in attempt');
console.log('errors:',errs.length,errs.slice(0,3).join(' | '));
console.log(fails?'INTERACTION CHECKS FAILED':'INTERACTION CHECKS PASSED');
await b.close();process.exit(fails?1:0)})();
