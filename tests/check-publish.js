// Publish flow against the LIVE worker (requests are relayed with Forge's real origin header).
const puppeteer=require(process.env.PPT||'puppeteer-core'),http=require('http'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..','public');const mt={'.html':'text/html','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png'};
const srv=http.createServer((q,r)=>{let u=q.url.split('?')[0];if(u.startsWith('/api/')){r.statusCode=503;return r.end('{}')}try{r.setHeader('content-type',mt[path.extname(u==='/'?'index.html':u)]||'text/plain');r.end(fs.readFileSync(root+(u==='/'?'/index.html':u)))}catch(e){r.statusCode=404;r.end()}}).listen(0);
const sleep=t=>new Promise(r=>setTimeout(r,t));let bad=0,notrun=0;const ok=(c,m)=>{console.log(c?'PASS':'FAIL',m);if(!c)bad++};
const W='https://forge-publish.aethongroup.workers.dev';
const STAMP='/tmp/forge/publish-verified';
const readStamp=()=>{try{return JSON.parse(fs.readFileSync(STAMP,'utf8'))}catch(e){return null}};
const stampAge=()=>{const s=readStamp();return s&&s.at?Math.round((Date.now()-s.at)/3600e3):null};
(async()=>{const b=await puppeteer.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--no-sandbox']});
for(const [lang,say] of [['en',['a website for my coffee shop','Bean Co']],['ar',['موقع لمحل قهوة','بن كو']]]){
 const c=await b.createBrowserContext();const pg=await c.newPage();await pg.setViewport({width:576,height:1000});const errs=[];pg.on('pageerror',e=>errs.push(String(e).slice(0,100)));
 await pg.setRequestInterception(true);let posts=[];
 pg.on('request',async rq=>{const u=rq.url();if(u.startsWith(W)){try{const o={method:rq.method(),headers:{'content-type':'application/json',origin:'https://aethonforge.pages.dev'}};if(rq.method()==='POST')o.body=rq.postData();const r=await fetch(u,o);const t=await r.text();posts.push(u.replace(W,''));rq.respond({status:r.status,contentType:'application/json',headers:{'access-control-allow-origin':'*','access-control-allow-headers':'content-type','access-control-allow-methods':'GET, POST, OPTIONS'},body:t})}catch(e){rq.abort()}}else rq.continue()});
 await pg.evaluateOnNewDocument(l=>{try{localStorage.setItem('forge-ui',JSON.stringify({lang:l,th:'dark'}))}catch(e){}},lang);
 await pg.goto('http://localhost:'+srv.address().port+'/');await sleep(700);
 /* the subject must be in front before any pixel is measured or any file is written */
 await require('./lib/subject.js').assertSubject(pg, { marker: '#cx' });
 for(const m of say){await pg.evaluate(m=>{const t=document.querySelector('#cxin');t.value=m;t.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))},m);await sleep(1500)}
 ok(await pg.evaluate(()=>!!site),lang+' project built');
 ok(await pg.evaluate(()=>!!document.getElementById('tbpb')&&document.getElementById('tbpb').offsetWidth>0),lang+' toolbar Publish button visible');
 await pg.evaluate(()=>document.getElementById('tbpb').click());await sleep(3500);
 const url=await pg.evaluate(()=>{const i=document.querySelector('#pubdlg input');return i?i.value:''});
 const limited=await pg.evaluate(()=>{const d=document.querySelector('#pubdlg');return !!d&&/Too many publishes/i.test(d.innerText)});
 if(limited){const age=stampAge();const stale=age===null||age>24;
   /* A rate limit is not a pass and not a failure: it is this gate not having run. It must never read
      green, whatever the age of the last real verification, because a green tick would claim the publish
      path was exercised when it was not. Exit 78 is the "not run" code the pipeline recognises. */
   notrun++;console.log('NOT RUN',lang,'the publish host answered its rate limit, so the publish path was not exercised'
     +(age===null?' (no earlier real verification recorded)':' (last real verification '+age+'h ago)'));
   await c.close();continue}
 if(!url){const why=await pg.evaluate(()=>{const d=document.querySelector('#pubdlg');return d?d.innerText.replace(/\s+/g,' ').slice(0,180):'(no dialog)'});
   console.log('DIAG',lang,'publish produced no link; the dialog said: '+why)}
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
 // the route back: close everything, come back later, and take the site down from Settings
 await pg.evaluate(()=>{const d=document.querySelector('#pubdlg');if(d)d.style.display='none'});await sleep(300);
 await pg.evaluate(()=>{document.getElementById('cxset').click()});await sleep(900);
 const row=await pg.evaluate(()=>{const b=document.getElementById('pubrowb');const w=b?b.offsetWidth:0;return {exists:!!b,visible:w>0}});
 ok(row.exists&&row.visible,lang+' Settings shows the published site row after the card is closed');
 // the row must be reachable on a phone: not hidden under the chat composer
 await pg.setViewport({width:390,height:844});await sleep(500);
 const reach=await pg.evaluate(()=>{const ob=document.querySelector('#ovst .ob');const b=document.getElementById('pubrowb');if(!ob||!b)return {ok:false,why:'missing'};ob.scrollTop=ob.scrollHeight;const r=b.getBoundingClientRect();const cx=Math.round(r.left+r.width/2),cy=Math.round(r.top+r.height/2);const top=document.elementFromPoint(cx,cy);const hit=b===top||b.contains(top);return {ok:hit&&cy>0&&cy<innerHeight,why:hit?'':'covered by '+(top?top.tagName+'.'+top.className:'nothing'),y:cy,h:innerHeight}});
 ok(reach.ok,lang+' published-site row is tappable on a phone ('+JSON.stringify(reach)+')');
 await pg.setViewport({width:576,height:1000});await sleep(300);
 await pg.evaluate(()=>{document.getElementById('pubrowb').click()});await sleep(800);
 const manage=await pg.evaluate(()=>{const d=document.querySelector('#pubdlg');const i=d?d.querySelector('input'):null;
  return {open:!!d&&getComputedStyle(d).display!=='none',link:i?i.value:'',buttons:d?[...d.querySelectorAll('button')].map(b=>b.textContent):[]}});
 ok(manage.open&&manage.link===url,lang+' manage card reopens with the same link');
 ok(manage.buttons.some(b=>/Unpublish|الغي/.test(b)),lang+' manage card offers unpublish');
 await pg.evaluate(()=>{[...document.querySelectorAll('#pubdlg button')].find(b=>/Unpublish|الغي/.test(b.textContent)).click()});await sleep(600);
 const confirm=await pg.evaluate(()=>{const d=document.querySelector('#pubdlg');return d?[...d.querySelectorAll('button')].map(b=>b.textContent):[]});
 ok(confirm.some(b=>/Yes|أيوه/.test(b)),lang+' unpublish asks for confirmation first');
 if(url){const r0=await fetch(url);ok(r0.status===200,lang+' link still live before the confirm ('+r0.status+')')}
 await pg.evaluate(()=>{[...document.querySelectorAll('#pubdlg button')].find(b=>/Yes|أيوه/.test(b.textContent)).click()});await sleep(3500);
 if(url){const r=await fetch(url);ok(r.status===404,lang+' confirmed unpublish: link returns 404 ('+r.status+')')}
 ok(await pg.evaluate(()=>!site.pubId),lang+' pubId cleared');
 ok(errs.length===0,lang+' no JS errors '+errs.join('|'));await c.close()}
await b.close();srv.close();
if(!bad){try{fs.writeFileSync(STAMP,JSON.stringify({at:Date.now(),by:'check-publish'}))}catch(e){}}
console.log(bad?bad+' FAILED':'PUBLISH CHECKS PASSED');if(notrun&&!bad){console.log('PUBLISH GATE NOT RUN: the publish host rate-limited every attempt ('+notrun+' language(s)); this build is not fully gated');process.exit(78)}
process.exit(bad?1:0)})();
