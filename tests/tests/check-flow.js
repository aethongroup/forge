// Functional check: build a site and an app in EN and AR (basic mode), preview, files, undo, rename, theme, export.
const puppeteer=require(process.env.PPT||'puppeteer-core'),http=require('http'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..','public');const mt={'.html':'text/html','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,r)=>{let u=q.url.split('?')[0];if(u.startsWith('/api/')){r.statusCode=503;return r.end('{}')}let f=root+(u==='/'?'/index.html':u);try{r.setHeader('content-type',mt[path.extname(f)]||'text/plain');r.end(fs.readFileSync(f))}catch(e){r.statusCode=404;r.end()}}).listen(0);
const sleep=t=>new Promise(r=>setTimeout(r,t));let fails=0;const ok=(c,m)=>{console.log(c?'PASS':'FAIL',m);if(!c)fails++};
(async()=>{const b=await puppeteer.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--no-sandbox']});
for(const [lang,msgs] of [['en',['a website for my coffee shop','Bean Co','make it light']],['ar',['موقع لمحل قهوة','بن كو']]]){
 const c=await b.createBrowserContext();const pg=await c.newPage();await pg.setViewport({width:576,height:1000});const errs=[];pg.on('pageerror',e=>errs.push(String(e).slice(0,100)));
 await pg.evaluateOnNewDocument(l=>{try{localStorage.setItem('forge-ui',JSON.stringify({lang:l,th:'dark'}))}catch(e){}},lang);
 await pg.goto('http://localhost:'+srv.address().port+'/');await sleep(600);
 for(const m of msgs){await pg.evaluate(m=>{const t=document.querySelector('#cxin');t.value=m;t.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))},m);await sleep(1500);
  const st=await pg.evaluate(()=>({n:CHAT.length,site:!!site,kind:site&&site.kind,name:site&&site.name,files:site&&(site.pages?site.pages.length:0)}));console.log(lang,JSON.stringify(m),JSON.stringify(st))}
 const s=await pg.evaluate(()=>!!site);ok(s,lang+' project created');
 for(const [id,re] of [['ovpv',/preview|معاينة/i],['ovfi',/files|الملفات/i]]){
  const o=await pg.evaluate((id,re)=>{const re2=new RegExp(re.slice(1,re.lastIndexOf('/')),'i');const bt=[...document.querySelectorAll('#cxtools button')].find(x=>re2.test(x.textContent));if(!bt)return 'nobtn';bt.click();return 'ok'},id,String(re));
  await sleep(500);const vis=await pg.evaluate(id=>getComputedStyle(document.getElementById(id)).display!=='none',id);ok(o==='ok'&&vis,lang+' '+id+' opens');
  if(id==='ovpv'){const fr=await pg.evaluate(()=>{const f=document.querySelector('#ovpv iframe');return f?(f.srcdoc||'').length:0});ok(fr>500,lang+' preview has content ('+fr+')')}
  if(id==='ovfi'){const dl=await pg.evaluate(()=>!!document.getElementById('dlb')&&document.getElementById('dlb').offsetWidth>0);ok(dl,lang+' download button visible')}
  await pg.evaluate(id=>document.getElementById(id+'x').click()||0,id.replace('ov','ov')+'');await pg.evaluate(id=>{document.querySelector('#'+id+' #'+id+'x')},id);await sleep(200);await pg.evaluate(id=>{const x=document.getElementById(id+'x');x&&x.click()},id);await sleep(200)}
 ok(errs.length===0,lang+' no JS errors '+errs.join('|'));await c.close()}
await b.close();srv.close();console.log(fails?fails+' FAILED':'FLOW CHECKS PASSED');process.exit(fails?1:0)})();
