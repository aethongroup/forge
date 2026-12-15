// Real web permission paths, fresh browser (no native bridge), for the rows the card actually carries.
//
// 2026-12-15: the card lists two rows, clipboard and persistent storage, because the app implements those two
// and nothing else. The camera and microphone paths this file used to drive are gone with the rows - the app
// never opened a camera or recorded audio - so what is proved here is the real behaviour of what is left:
//  - clipboard reads Automatic, has no Allow button, and never touches clipboard contents
//  - storage reads its state from navigator.storage.persisted(), and Allow reaches navigator.storage.persist()
//  - the four removed rows (camera, microphone, notifications, location) are absent, and the count is 2, so an
//    empty card cannot pass by being empty
const puppeteer=require(process.env.PPT||'puppeteer-core'),http=require('http'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..','public');const mt={'.html':'text/html','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png'};
const srv=http.createServer((q,r)=>{let u=q.url.split('?')[0];if(u.startsWith('/api/')){r.statusCode=503;return r.end('{}')}try{r.setHeader('content-type',mt[path.extname(u==='/'?'index.html':u)]||'text/plain');r.end(fs.readFileSync(root+(u==='/'?'/index.html':u)))}catch(e){r.statusCode=404;r.end()}}).listen(0);
const sleep=t=>new Promise(r=>setTimeout(r,t));let bad=0;const ok=(c,m)=>{console.log(c?'PASS':'FAIL',m);if(!c)bad++};
(async()=>{const b=await puppeteer.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--no-sandbox']});
const url='http://localhost:'+srv.address().port+'/';
const c=await b.createBrowserContext();const pg=await c.newPage();await pg.setViewport({width:576,height:1000});
const errs=[];pg.on('pageerror',e=>errs.push(String(e).slice(0,100)));
await pg.evaluateOnNewDocument(()=>{try{localStorage.setItem('forge-ui',JSON.stringify({lang:'en',th:'dark'}))}catch(e){}
 window.__clip=0;window.__persist=0;
 if(navigator.clipboard){const ow=navigator.clipboard.writeText.bind(navigator.clipboard);navigator.clipboard.writeText=function(t){window.__clip++;return ow(t)}}
 if(navigator.storage&&navigator.storage.persist){const op=navigator.storage.persist.bind(navigator.storage);navigator.storage.persist=function(){window.__persist++;return op()}}});
await pg.goto(url);await sleep(1200);await pg.evaluate(()=>document.querySelector('#cxset').click());await sleep(700);
const rows=await pg.evaluate(()=>[...document.querySelectorAll('.drow')].map(r=>r.dataset.k));
ok(rows.length===2,'the card lists exactly the two implemented capabilities (found '+rows.length+': '+rows.join(',')+')');
const dead=rows.filter(k=>['camera','microphone','notifications','location','overlay','usage','home','allfiles','contacts','notifaccess','battery'].includes(k));
ok(dead.length===0,'no row without a feature came back (found '+dead.length+')');
const clip=await pg.evaluate(()=>{const r=document.querySelector('.drow[data-k=clipboard]');return r?{s:r.dataset.s,btns:r.querySelectorAll('button').length}:null});
ok(!!clip&&clip.s==='auto'&&clip.btns===0,'clipboard reads Automatic with no Allow button: '+JSON.stringify(clip));
ok(await pg.evaluate(()=>window.__clip===0),'clipboard contents never touched by the card');
const st0=await pg.evaluate(()=>{const r=document.querySelector('.drow[data-k=storage]');return r?r.dataset.s:null});
const bt=await pg.evaluate(()=>{const b=document.querySelector('.drow[data-k=storage] button');if(b){b.click();return true}return false});
await sleep(900);
const st1=await pg.evaluate(()=>{const r=document.querySelector('.drow[data-k=storage]');return r?r.dataset.s:null});
const per=await pg.evaluate(()=>window.__persist);
ok(['on','off'].includes(st0)&&['on','off'].includes(st1),'storage reads a real persisted() state ('+st0+' -> '+st1+')');
ok(bt?per===1:true,'the Allow path reached navigator.storage.persist() ('+(bt?'persist calls: '+per:'no button: already decided')+')');
ok(errs.length===0,'no JS errors '+errs.join('|'));
await c.close();await b.close();srv.close();console.log(bad?bad+' FAILED':'REAL-PERMS CHECKS PASSED');process.exit(bad?1:0)})();
