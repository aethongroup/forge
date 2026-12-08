const puppeteer=require(process.env.PPT),http=require('http'),fs=require('fs'),path=require('path');
const root='/tmp/forge/site-preview/public';const mt={'.html':'text/html','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json','.woff2':'font/woff2','.ico':'image/x-icon'};
const srv=http.createServer((q,r)=>{let u=q.url.split('?')[0];if(u.startsWith('/api/')){r.statusCode=503;return r.end('{}')}let f=root+(u==='/'?'/index.html':u);try{r.setHeader('content-type',mt[path.extname(f)]||'text/plain');r.end(fs.readFileSync(f))}catch(e){r.statusCode=404;r.end()}}).listen(0);
const sleep=t=>new Promise(r=>setTimeout(r,t));
(async()=>{const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
const ALL='af am az be bg bn bs ca ceb cs cy da de el eo es et eu fa fi fr fy ga gl gu ha haw he hi hr ht hu hy id ig is it ja ka kk km kn ko ku ky la lb lo lt lv mg mk ml mn mr ms mt my ne nl no ny pa pl ps pt ro ru rw sd si sk sl sm sn so sq sr sv sw ta te tg th tl tr uk ur uz vi xh yi yo zh-CN zh-TW zu'.split(' ');
const SL=(process.env.SLICE||'0,96').split(',').map(Number);if(process.env.LANGS){ALL.length=0;process.env.LANGS.split(',').forEach(x=>ALL.push(x))}
let bad=0;
for(const lang of ALL.slice(SL[0],SL[1])){
 const pg=await (await b.createBrowserContext()).newPage();await pg.setViewport({width:576,height:1000});const errs=[];pg.on('pageerror',e=>errs.push(String(e.stack||e).slice(0,600)));
 await pg.evaluateOnNewDocument(l=>{try{localStorage.setItem('forge-ui',JSON.stringify({lang:'en',th:'dark'}));localStorage.setItem('forge-tl',l)}catch(e){}},lang);
 await pg.goto('http://localhost:'+srv.address().port+'/');await sleep(1000);
 let r;for(let a=0;a<3;a++){try{r=await pg.evaluate(()=>{
   const msgs=[...document.querySelectorAll('#cxlog>*')].map(e=>e.className+'|'+e.textContent.slice(0,120)).filter(t=>t.length>30);
   let t=msgs.find(x=>x.includes('|'))||'NONE';if(t.includes('|'))t=t.split('|').slice(1).join('|');
   return {txt:t.slice(0,140),shop:t.includes('gestion de boutique')||t.includes('réservations')||t.includes('مدیر فروشگاه')||t.includes('店舗管理')||t.includes('meneja wa duka')||t.includes('Ladenverwaltung'),dir:document.documentElement.dir}});break}catch(e){await sleep(700);try{await pg.reload({waitUntil:'domcontentloaded'})}catch(e2){}await sleep(900)}}
 const isEn=r.txt.startsWith('Hi, I am Forge')||r.txt==='NONE';
 if(process.env.LANGS||errs.length||r.txt==='NONE'||isEn){bad++;console.log((errs.length||r.txt==='NONE'||isEn?'BAD':'ok'),lang,JSON.stringify(r),'errs',errs.length,(errs[0]||'').slice(0,120))}else console.log('ok',lang,r.dir);
 await pg.close()}
await b.close();srv.close();console.log('BAD COUNT',bad);process.exit(0)})();
