// Every overlay's close button must be the TOPMOST element at its own centre, at phone widths.
// A gate that only checks the button exists cannot see a sticky bar sitting on top of it.
const puppeteer=require(process.env.PPT||'puppeteer-core'),http=require('http'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..','public');
const mt={'.html':'text/html','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png'};
const srv=http.createServer((q,r)=>{let u=q.url.split('?')[0];if(u.startsWith('/api/')){r.statusCode=503;return r.end('{}')}
 try{const f=path.join(root,u==='/'?'index.html':u);const d=fs.readFileSync(f);r.setHeader('content-type',mt[path.extname(f)]||'application/octet-stream');r.end(d)}catch(e){r.statusCode=404;r.end('nf')}});
// screenshots are evidence, not the verdict: on a machine with no /downloads the gate still measures, and
// says out loud that the picture was not saved rather than turning a missing directory into a failed check.
const SHOT=process.env.FORGE_DL_DIR||'/downloads';try{fs.mkdirSync(SHOT,{recursive:true})}catch(e){}
const sleep=t=>new Promise(r=>setTimeout(r,t));let bad=0;const ok=(c,m)=>{console.log(c?'PASS':'FAIL',m);if(!c)bad++};
(async()=>{await new Promise(r=>srv.listen(0,r));
const b=await puppeteer.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--no-sandbox']});
for(const w of [360,390]){
 const c=await b.createBrowserContext();const pg=await c.newPage();
 await pg.setViewport({width:w,height:800,isMobile:true,hasTouch:true,deviceScaleFactor:2});
 await pg.evaluateOnNewDocument(()=>{try{localStorage.setItem('forge-ui',JSON.stringify({lang:'en',th:'dark'}))}catch(e){}});
 await pg.goto('http://localhost:'+srv.address().port+'/');await sleep(700);
 /* the subject must be in front before any pixel is measured or any file is written */
 await require('./lib/subject.js').assertSubject(pg, { marker: '#cx' });
 for(const m of ['a website for my coffee shop','Bean Co']){
  await pg.evaluate(m=>{const t=document.querySelector('#cxin');t.value=m;t.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))},m);await sleep(500)}
 await sleep(2200);
 const built=await pg.evaluate(()=>!!window.site);
 ok(built,w+' site built');
 for(const [id,label,fn] of [['ovpv','Preview','tbpv'],['ovfi','Files','tbfi'],['ovst','Settings','cxset']]){
  await pg.evaluate(f=>{document.getElementById(f).click()},fn);
  await sleep(700);
  const r=await pg.evaluate(id=>{
   const ov=document.getElementById(id);if(!ov||!ov.classList.contains('on'))return{err:'overlay not open'};
   const btn=document.getElementById(id+'x');if(!btn)return{err:'no close button'};
   const q=btn.getBoundingClientRect();const cx=Math.round(q.left+q.width/2),cy=Math.round(q.top+q.height/2);
   const el=document.elementFromPoint(cx,cy);
   return {cx,cy,hit:el?(el.id||el.tagName+'.'+el.className):'null',isBtn:!!el&&(el===btn||btn.contains(el)),
     z:getComputedStyle(ov).zIndex,onScreen:q.width>0&&q.left>=0&&q.right<=innerWidth&&q.top>=0,box:[Math.round(q.left),Math.round(q.top),Math.round(q.width),Math.round(q.height)]}},id);
  ok(!r.err&&r.isBtn,w+' '+label+' ✕ is the topmost element at its centre  '+JSON.stringify(r));
  try{await pg.screenshot({path:SHOT+'/ov-'+id+'-'+w+'.png'})}catch(e){console.log('NOTE: screenshot not saved for '+id+' at '+w+' ('+String(e).slice(0,60)+')')}
  await pg.evaluate(id=>{const x=document.getElementById(id+'x');if(x)x.click()},id);await sleep(400);
  ok(await pg.evaluate(id=>!document.getElementById(id).classList.contains('on'),id),w+' '+label+' closes on tap');
 }
 await c.close();
}
await b.close();srv.close();console.log(bad?'OVERLAY HIT: '+bad+' FAILED':'OVERLAY HIT: all passed');process.exit(bad?1:0)})().catch(e=>{console.error(e);process.exit(1)});
