// Automated layout check: every Forge screen must scroll to its end and fit small phones, landscape and desktop windows.
// Run: node tests/check-scroll.js   (needs puppeteer-core + Chrome: set CHROME=/path)
const puppeteer=require(process.env.PPT||'puppeteer-core'),http=require('http'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..','public');
const mt={'.html':'text/html','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,r)=>{let u=q.url.split('?')[0];if(u.startsWith('/api/')){r.statusCode=503;return r.end('{}')}let f=root+(u==='/'?'/index.html':u);try{r.setHeader('content-type',mt[path.extname(f)]||'text/plain');r.end(fs.readFileSync(f))}catch(e){r.statusCode=404;r.end()}}).listen(0);
const VPS_ALL=[[320,480],[360,640],[576,1000],[800,360],[667,320],[1100,700]];const VPS=process.env.VP?VPS_ALL.filter((v,i)=>process.env.VP.split(',').includes(String(i))):VPS_ALL;
const sleep=t=>new Promise(r=>setTimeout(r,t));
let fails=[];const bad=(m)=>{fails.push(m);console.log('FAIL',m)};
(async()=>{const port=srv.address().port;
const b=await puppeteer.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--no-sandbox']});
for(const [w,h] of VPS)for(const lang of['en','ar'])for(const th of['dark','light']){
 const tag=`${w}x${h}/${lang}/${th}`;const c=await b.createBrowserContext();const pg=await c.newPage();await pg.setViewport({width:w,height:h});
 const errs=[];pg.on('pageerror',e=>errs.push(String(e).slice(0,120)));
 await pg.evaluateOnNewDocument((th,lang)=>{try{localStorage.setItem('forge-ui',JSON.stringify({lang,th}))}catch(e){}},th,lang);
 await pg.goto(`http://localhost:${port}/`);await sleep(600);
 const ovx=()=>pg.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1||document.body.scrollWidth>innerWidth+1);
 // generic: every visible scroller must reach its end and its last child must end inside the viewport
 const scrollCheck=async(name)=>{const r=await pg.evaluate(()=>{const out=[];const vh=innerHeight;
  for(const e of document.querySelectorAll('#cxlog,.ov .ob,.ov pre,.amd,.aam [class*=bx],.aam .box')){const cs=getComputedStyle(e);if(cs.display==='none'||!e.offsetParent&&cs.position!=='fixed')continue;const rc=e.getBoundingClientRect();if(!rc.width||!rc.height)continue;
   e.scrollTop=1e6;const last=[...e.children].filter(x=>getComputedStyle(x).display!=='none').pop();const lb=last?last.getBoundingClientRect().bottom:0;
   const reach=e.scrollTop+e.clientHeight>=e.scrollHeight-2;const clipped=rc.bottom>vh+2||rc.top<-2||rc.right>innerWidth+2;
   const lastCut=last&&lb>rc.bottom+3&&lb>vh+2;if(!reach||clipped||lastCut)out.push((e.id||e.className)+' reach='+reach+' clipped='+clipped+' lastCut='+lastCut)}
  return out});r.forEach(x=>bad(`${tag} ${name}: ${x}`))};
 if(await ovx())bad(tag+' home horizontal overflow');
 // controls inside viewport
 const outside=await pg.evaluate(()=>[...document.querySelectorAll('#cxtop button,#cxbar button,#cxbar textarea,#cxtools button')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&(r.right>innerWidth+1||r.left<-1)&&!e.closest('#cxtools,#cxch')}).map(e=>e.id||e.textContent.trim().slice(0,12)));
 if(outside.length)bad(tag+' controls outside viewport: '+outside.join(','));
 // long chat must scroll
 await pg.evaluate(()=>{for(let i=0;i<30;i++)CHAT.push({w:i%2?'u':'a',t:'Line '+i+' of a long chat message to force scrolling '.repeat(3)});drawChat()});await scrollCheck('long chat');
 const inbar=await pg.evaluate(()=>{const r=document.querySelector('#cxin').getBoundingClientRect();return r.bottom<=innerHeight+1&&r.top>=0});if(!inbar)bad(tag+' input bar not visible');
 await pg.evaluate(()=>{CHAT.length=1;drawChat()});
 // settings
 await pg.evaluate(()=>document.querySelector('#cxset').click());await sleep(300);await scrollCheck('settings');
 const clicks=await pg.evaluate(()=>{const o=document.querySelector('#ovst');return !!o&&getComputedStyle(o).display!=='none'});if(!clicks)bad(tag+' settings did not open');
 await pg.evaluate(()=>document.querySelector('#ovst .oh button, #ovstx')&&document.querySelector('#ovstx').click());await sleep(200);
 // build an app then preview + files
 await pg.evaluate(()=>{const t=document.querySelector('#cxin');t.value='make a bookings app';t.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))});await sleep(1200);
 for(const [lbl,id] of [['preview','ovpv'],['files','ovfi']]){
  const ok=await pg.evaluate((id)=>{const btn=[...document.querySelectorAll('#cxtools button')].find(x=>x.textContent&&(id==='ovpv'?/preview|معاينة/i:/files|الملفات/i).test(x.textContent));if(!btn)return false;btn.click();return true},id);
  if(!ok){bad(`${tag} ${lbl} button missing`);continue}
  await sleep(500);await scrollCheck(lbl);
  const head=await pg.evaluate((id)=>{const x=document.querySelector('#'+id+' .oh');const r=x&&x.getBoundingClientRect();return !!r&&r.top>=0&&r.right<=innerWidth+1&&[...x.querySelectorAll('button')].every(b=>{const q=b.getBoundingClientRect();return q.right<=innerWidth+1&&q.left>=-1})},id);
  if(!head)bad(`${tag} ${lbl} header controls cut off`);
  await pg.evaluate((id)=>{const x=document.querySelector('#'+id+'x');x&&x.click()},id);await sleep(200)}
 // sign-in modal
 await pg.evaluate(()=>{const a=document.querySelector('#cxacct');a&&a.click()});await sleep(500);await scrollCheck('sign-in');await pg.keyboard.press('Escape');
 if(errs.length)bad(tag+' JS errors: '+errs.join('|'));
 await c.close()}
await b.close();srv.close();
console.log(fails.length?`\n${fails.length} problem(s)`:'\nALL SCROLL/FIT CHECKS PASSED');process.exit(fails.length?1:0)})();
