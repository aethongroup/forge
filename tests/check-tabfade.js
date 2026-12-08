// Gate: a horizontally scrolling chip row must show an edge fade whenever it overflows, in LTR and RTL.
// Catches the v46 regression where the fade CSS selected a class nothing carried, so nothing faded.
const puppeteer=require(process.env.PPT||'puppeteer-core'),http=require('http'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..','public');
const mt={'.html':'text/html','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,r)=>{let u=q.url.split('?')[0];if(u.startsWith('/api/')){r.statusCode=503;return r.end('{}')}let f=root+(u==='/'?'/index.html':u);try{r.setHeader('content-type',mt[path.extname(f)]||'text/plain');r.end(fs.readFileSync(f))}catch(e){r.statusCode=404;r.end()}}).listen(0);
const sleep=t=>new Promise(r=>setTimeout(r,t));
let fails=0;const bad=m=>{fails++;console.log('FAIL',m)};const ok=m=>console.log('PASS',m);
(async()=>{const port=srv.address().port;
const b=await puppeteer.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
for(const lang of['en','ar'])for(const th of['light','dark']){
  const tag=`${lang}/${th}`;const c=await b.createBrowserContext();const pg=await c.newPage();await pg.setViewport({width:360,height:700});
  await pg.evaluateOnNewDocument((th,lang)=>{try{localStorage.setItem('forge-ui',JSON.stringify({lang,th}));localStorage.setItem('forge:intro-seen','1')}catch(e){}},th,lang);
  await pg.goto(`http://localhost:${port}/`);await sleep(800);
  // synthetic overflow inside a real .ov container: same selectors the product uses
  const r=await pg.evaluate(async()=>{
    const host=document.createElement('div');host.className='ov on';host.style.cssText='position:fixed;left:0;top:0;width:360px;z-index:99999';
    const sub=document.createElement('div');sub.className='sub';sub.style.cssText='display:flex;gap:6px;overflow-x:auto';
    for(let i=0;i<8;i++){const s=document.createElement('span');s.className='chip';s.textContent='manifest.webmanifest'+i;s.style.whiteSpace='nowrap';sub.appendChild(s)}
    host.appendChild(sub);document.body.appendChild(host);
    await new Promise(r=>setTimeout(r,700));
    const m=()=>getComputedStyle(sub).maskImage||getComputedStyle(sub).webkitMaskImage||'none';
    const start={cls:sub.className,mask:m(),sw:sub.scrollWidth,cw:sub.clientWidth};
    sub.scrollLeft=(document.documentElement.dir==='rtl'?-99999:99999);await new Promise(r=>setTimeout(r,300));
    const end={cls:sub.className,mask:m()};
    sub.scrollLeft=0;await new Promise(r=>setTimeout(r,300));
    const back={cls:sub.className,mask:m()};
    host.remove();
    return {start,end,back,dir:document.documentElement.dir};
  });
  const wantDir=r.dir==='rtl'?'to left':'to right';
  if(r.start.sw<=r.start.cw+3){bad(`${tag} synthetic row did not overflow (sw=${r.start.sw} cw=${r.start.cw})`);await c.close();continue}
  if(!/can-scroll/.test(r.start.cls))bad(`${tag} start: can-scroll class missing (${r.start.cls})`);
  if(r.start.mask==='none')bad(`${tag} start: no edge fade, mask=none`);
  else if(!r.start.mask.includes(wantDir))bad(`${tag} start: fade points the wrong way for dir=${r.dir} (${r.start.mask.slice(0,40)})`);
  else ok(`${tag} start: fade on the ${r.dir==='rtl'?'left':'right'} edge`);
  if(r.end.mask==='none')bad(`${tag} end: fade disappeared`);
  else if(!r.end.mask.includes(wantDir))bad(`${tag} end: fade points the wrong way (${r.end.mask.slice(0,40)})`);
  if(!/at-end/.test(r.end.cls))bad(`${tag} end: at-end class missing (${r.end.cls})`);
  if(!/scrolled/.test(r.end.cls))bad(`${tag} end: scrolled class missing (${r.end.cls})`);
  await c.close();
}
// real page: build, open Files, the tab row the user actually sees
const c=await b.createBrowserContext();const pg=await c.newPage();await pg.setViewport({width:360,height:700});
await pg.evaluateOnNewDocument(()=>{try{localStorage.setItem('forge-ui',JSON.stringify({lang:'ar',th:'dark'}));localStorage.setItem('forge:intro-seen','1')}catch(e){}});
await pg.goto(`http://localhost:${port}/`);await sleep(900);
await pg.evaluate(()=>{const t=document.querySelector('#cxin');t.value='a todo app';t.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))});
await sleep(6500);
await pg.evaluate(()=>{const b=document.getElementById('tbfi');if(b&&!b.disabled)b.click()});await sleep(1200);
const real=await pg.evaluate(()=>{const s=document.querySelector('#ovfi .sub');if(!s)return null;const cs=getComputedStyle(s);
 return {cls:s.className,mask:cs.maskImage||'none',sw:s.scrollWidth,cw:s.clientWidth}});
if(!real)bad('real page: file tab row not found');
else{
 if(real.sw<=real.cw+3)bad(`real page: tab row did not overflow (${real.sw}/${real.cw})`);
 if(real.mask==='none')bad('real page: tab row has no fade while overflowing');
 if(!/can-scroll/.test(real.cls))bad(`real page: tab row class ${real.cls}`);
 if(real.mask!=='none'&&/can-scroll/.test(real.cls))ok(`real page ar/dark 360: tabs overflow ${real.sw}/${real.cw}, fade present, class "${real.cls}"`);
}
await b.close();srv.close();
console.log(fails?`TAB FADE CHECK FAILED (${fails})`:'TAB FADE CHECK PASSED');
process.exit(fails?1:0)})();
