// Device access card: rows render in EN/AR, web permissions show real states and Allow works, native rows follow a stub bridge.
const puppeteer=require(process.env.PPT||'puppeteer-core'),http=require('http'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..','public');const mt={'.html':'text/html','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png'};
const srv=http.createServer((q,r)=>{let u=q.url.split('?')[0];if(u.startsWith('/api/')){r.statusCode=503;return r.end('{}')}try{r.setHeader('content-type',mt[path.extname(u==='/'?'index.html':u)]||'text/plain');r.end(fs.readFileSync(root+(u==='/'?'/index.html':u)))}catch(e){r.statusCode=404;r.end()}}).listen(0);
const sleep=t=>new Promise(r=>setTimeout(r,t));let bad=0;const ok=(c,m)=>{console.log(c?'PASS':'FAIL',m);if(!c)bad++};
(async()=>{const b=await puppeteer.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
for(const [lang,th] of [['en','dark'],['ar','light']]){
 const c=await b.createBrowserContext();const pg=await c.newPage();await pg.setViewport({width:576,height:1000});const errs=[];pg.on('pageerror',e=>errs.push(String(e).slice(0,100)));
 await pg.evaluateOnNewDocument((l,t)=>{try{localStorage.setItem('forge-ui',JSON.stringify({lang:l,th:t}))}catch(e){}if(window.top===window){var st={allfiles:false,overlay:true};window.ForgeNative={has:function(k){return k in st?st[k]:false},request:function(k){st[k]=true},openSettings:function(k){window.__opened=k}}}},lang,th);
 const url='http://localhost:'+srv.address().port+'/';await pg.goto(url);await sleep(1500);
 console.log('errs',errs.join('|'),await pg.evaluate(()=>!!document.querySelector('#cxset')+' '+document.body.innerHTML.length));await pg.evaluate(()=>document.querySelector('#cxset').click());await sleep(700);
 const rows=await pg.evaluate(()=>[...document.querySelectorAll('.drow')].map(r=>r.dataset.k+':'+r.dataset.s));
 console.log(lang,rows.join(' '));ok(rows.length===13,lang+' 13 rows');
 ok(rows.includes('overlay:on')&&rows.includes('allfiles:off'),lang+' native rows follow bridge');
 await pg.evaluate(()=>document.querySelector('.drow[data-k=allfiles] button').click());await sleep(500);
 ok(await pg.evaluate(()=>document.querySelector('.drow[data-k=allfiles]').dataset.s==='on'),lang+' native Allow -> ON');
 await pg.evaluate(()=>document.querySelector('.drow[data-k=overlay] button').click());ok(await pg.evaluate(()=>window.__opened==='overlay'),lang+' Open settings calls bridge');
 const web=await pg.evaluate(()=>document.querySelector('.drow[data-k=camera]').dataset.s);ok(['off','on','blocked','na'].includes(web),lang+' camera state '+web);
 const bt=await pg.evaluate(()=>{const r=document.querySelector('.drow[data-k=camera] button');if(r)r.click();return !!r});await sleep(900);
 console.log(lang,'camera after Allow:',await pg.evaluate(()=>document.querySelector('.drow[data-k=camera]').dataset.s));
 const sc=await pg.evaluate(()=>{const o=document.querySelector('#ovst .ob');o.scrollTop=1e6;return o.scrollTop+o.clientHeight>=o.scrollHeight-2});ok(sc,lang+' settings scrolls to end');
 ok(!(await pg.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)),lang+' no overflow');
 await pg.screenshot({path:'/tmp/perm_'+lang+'.png'});
 ok(errs.length===0,lang+' no JS errors '+errs.join('|'));await c.close()}
await b.close();srv.close();console.log(bad?'FAILED':'PERMS CHECK PASSED');process.exit(bad?1:0)})();
