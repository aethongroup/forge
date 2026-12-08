const puppeteer=require(process.env.PPT||'puppeteer-core'),http=require('http'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..','public');const mt={'.html':'text/html','.js':'text/javascript','.json':'application/json'};
const srv=http.createServer((q,r)=>{let u=q.url.split('?')[0];if(u.startsWith('/api/')){r.statusCode=503;return r.end('{}')}try{r.setHeader('content-type',mt[path.extname(u==='/'?'index.html':u)]||'text/plain');r.end(fs.readFileSync(root+(u==='/'?'/index.html':u)))}catch(e){r.statusCode=404;r.end()}}).listen(0);
const sleep=t=>new Promise(r=>setTimeout(r,t));let bad=0;const ok=(c,m)=>{console.log(c?'PASS':'FAIL',m);if(!c)bad++};
(async()=>{const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
const pg=await (await b.createBrowserContext()).newPage();await pg.setViewport({width:1100,height:700});const errs=[];pg.on('pageerror',e=>errs.push(String(e).slice(0,120)));
await pg.goto('http://localhost:'+srv.address().port+'/');await sleep(800);
for(const m of ['a website for my coffee shop','Bean Co']){await pg.evaluate(m=>{const t=document.querySelector('#cxin');t.value=m;t.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))},m);await sleep(1500)}
const n=await pg.evaluate(()=>document.querySelectorAll('#secs .sec').length);ok(n>0,'sections editor renders '+n+' sections');
const tog=await pg.evaluate(()=>{const s=document.querySelector('#secs .sec');if(!s)return 'none';const was=s.classList.contains('open');s.querySelector('.sh').click();return was+'->'+s.classList.contains('open')});
ok(tog==='false->true','section expand/collapse works ('+tog+')');
const tog2=await pg.evaluate(()=>{const s=document.querySelector('#secs .sec');s.querySelector('.sh').click();return s.classList.contains('open')});
ok(tog2===false,'section collapses back');
ok(errs.length===0,'no JS errors '+errs.join('|'));
await b.close();srv.close();console.log(bad?'FAILED':'SECTION EDITOR CHECK PASSED');process.exit(bad?1:0)})();
