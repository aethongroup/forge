const puppeteer=require(''+(process.env.PPT||'puppeteer-core')+''),http=require('http'),fs=require('fs');
const srv=http.createServer((q,r)=>{let u=q.url.split('?')[0];if(u.startsWith('/api/')){r.statusCode=503;return r.end('{}')}try{r.setHeader('content-type',u.endsWith('.js')?'text/javascript':u.endsWith('.svg')?'image/svg+xml':u.endsWith('.png')?'image/png':'text/html');r.end(fs.readFileSync(''+require('path').join(__dirname,'..','public')+''+(u==='/'?'/index.html':u)))}catch(e){r.statusCode=404;r.end()}}).listen(0);
fs.writeFileSync('/tmp/a-notes.txt','hello');fs.writeFileSync('/tmp/menu-photo-final-version.css','body{}');
(async()=>{const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});let bad=0;const shots=[];
for(const [l,t] of [['en','dark'],['en','light'],['ar','dark'],['ar','light']]){const c=await b.createBrowserContext();const pg=await c.newPage();await pg.setViewport({width:576,height:1000});const errs=[];pg.on('pageerror',e=>errs.push(String(e).slice(0,100)));
 await pg.evaluateOnNewDocument((l,t)=>{try{localStorage.setItem('forge-ui',JSON.stringify({lang:l,th:t}))}catch(e){}},l,t);
 await pg.goto('http://localhost:'+srv.address().port+'/');await new Promise(r=>setTimeout(r,700));
 /* the subject must be in front before any pixel is measured or any file is written */
 await require('./lib/subject.js').assertSubject(pg, { marker: '#cx' });
 const inp=await pg.$('#cxfile');await inp.uploadFile('/tmp/a-notes.txt','/tmp/menu-photo-final-version.css');await new Promise(r=>setTimeout(r,500));
 const m=await pg.evaluate(()=>{const a=document.querySelector('#cxat').getBoundingClientRect(),c=document.querySelectorAll('#cxats span').length,x=document.documentElement.scrollWidth>innerWidth+1;return {w:a.width,h:a.height,chips:c,ov:x}});
 console.log(l,t,JSON.stringify(m),errs.join('|'));if(m.w>36||m.chips!==2||m.ov||errs.length)bad++;
 await pg.screenshot({path:`/tmp/att_${l}_${t}.png`,clip:{x:0,y:860,width:576,height:140}});await c.close()}
await b.close();srv.close();console.log(bad?'FAIL':'ATTACH CHECK PASSED')})();
