// Publish flow against the LIVE worker (requests are relayed with Forge's real origin header).
const puppeteer=require(process.env.PPT||'puppeteer-core'),http=require('http'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..','public');const mt={'.html':'text/html','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png'};
const srv=http.createServer((q,r)=>{let u=q.url.split('?')[0];if(u.startsWith('/api/')){r.statusCode=503;return r.end('{}')}try{r.setHeader('content-type',mt[path.extname(u==='/'?'index.html':u)]||'text/plain');r.end(fs.readFileSync(root+(u==='/'?'/index.html':u)))}catch(e){r.statusCode=404;r.end()}}).listen(0);
const sleep=t=>new Promise(r=>setTimeout(r,t));let bad=0;const ok=(c,m)=>{console.log(c?'PASS':'FAIL',m);if(!c)bad++};
const W='https://forge-publish.aethongroup.workers.dev';
(async()=>{const b=await puppeteer.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--no-sandbox']});
for(const [lang,say] of [['en',['a website for my coffee shop','Bean Co']],['ar',['موقع لمحل قهوة','بن كو']]]){
 const c=await b.createBrowserContext();const pg=await c.newPage();await pg.setViewport({width:576,height:1000});const errs=[];pg.on('pageerror',e=>errs.push(String(e).slice(0,100)));
 await pg.setRequestInterception(true);let posts=[];
 pg.on('request',async rq=>{const u=rq.url();if(u.startsWith(W)){try{const o={method:rq.method(),headers:{'content-type':'application/json',origin:'https://aethonforge.pages.dev'}};if(rq.method()==='POST')o.body=rq.postData();const r=await fetch(u,o);const t=await r.text();posts.push(u.replace(W,''));rq.respond({status:r.status,contentType:'application/json',headers:{'access-control-allow-origin':'*','access-control-allow-headers':'content-type','access-control-allow-methods':'GET, POST, OPTIONS'},body:t})}catch(e){rq.abort()}}else rq.continue()});
 await pg.evaluateOnNewDocument(l=>{try{localStorage.setItem('forge-ui',JSON.stringify({lang:l,th:'dark'}))}catch(e){}},lang);
 await pg.goto('http://localhost:'+srv.address().port+'/');await sleep(700);
 for(const m of say){await pg.evaluate(m=>{const t=document.querySelector('#cxin');t.value=m;t.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))},m);await sleep(1500)}
 ok(await pg.evaluate(()=>!!site),lang+' project built');
 ok(await pg.evaluate(()=>!!document.getElementById('tbpb')&&document.getElementById('tbpb').offsetWidth>0),lang+' toolbar Publish button visible');
 await pg.evaluate(()=>document.getElementById('tbpb').click());await sleep(3500);
 const url=await pg.evaluate(()=>{const i=document.querySelector('#pubdlg input');return i?i.value:''});
 ok(/^https:\/\/forge-publish\.aethongroup\.workers\.dev\/s\/[0-9a-f]{10}\/$/.test(url),lang+' got link '+url);
 if(url){const r=await fetch(url);const t=await r.text();ok(r.status===200&&/Bean Co|بن كو/.test(t),lang+' live page serves the site ('+r.status+', '+t.length+' bytes)')}
 await pg.screenshot({path:'/tmp/pub_'+lang+'.png'});
 const id1=await pg.evaluate(()=>site.pubId);
 await pg.evaluate(()=>{document.querySelector('#pubdlg').click()});await sleep(200);
 await pg.evaluate(()=>document.getElementById('cxin')&&0);
 const t2=await pg.evaluate(()=>{const t=document.querySelector('#cxin');t.value=document.documentElement.lang==='ar'||document.body.innerText.match(/[\u0600-\u06FF]/)?'انشر':'publish';t.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));return 1});await sleep(3500);
 const url2=await pg.evaluate(()=>{const i=document.querySelector('#pubdlg input');return i?i.value:''});
 ok(url2===url,lang+' chat "publish" re-publishes to the SAME link');
 const bw=await pg.evaluate(()=>{const d=document.querySelector('#pubdlg>div').getBoundingClientRect();return d.left>=0&&d.right<=innerWidth});ok(bw,lang+' dialog fits 576px');
 await pg.evaluate(()=>{[...document.querySelectorAll('#pubdlg button')].find(b=>/Unpublish|الغي/.test(b.textContent)).click()});await sleep(3000);
 if(url){const r=await fetch(url);ok(r.status===404,lang+' unpublished link returns 404 ('+r.status+')')}
 ok(await pg.evaluate(()=>!site.pubId),lang+' pubId cleared');
 ok(errs.length===0,lang+' no JS errors '+errs.join('|'));await c.close()}
await b.close();srv.close();console.log(bad?bad+' FAILED':'PUBLISH CHECKS PASSED');process.exit(bad?1:0)})();
