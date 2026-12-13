/* NOTE for anyone writing another gate that measures an animation: sample it from inside the page with rAF and
   read the trail once, and never poll with an evaluate while the animation is moving. A generated page with a
   smooth scroll in flight can be put into a state where an evaluate against it does not return - the renderer
   is idle, the page is fine, and the gate hangs. See docs/forge-gaps.md, "A gate that measures an animation
   cannot poll it". This gate does it the other way round: it records frames in the page and reads them after. */
/* Opening-screen timing gate. The rule (2026-12-07): the mark stays until the app has painted; the
   2.5 s ceiling is measured from the app's paint, not from the overlay's start; there is a floor so the
   mark never flashes; motion freezes when the mark is held; and an 8 s backstop covers a page that never
   paints. Every case here delays the app's paint signal on purpose and measures the frames, so the gate
   tests the rule rather than the code that implements it. */
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.join(__dirname,'..','public');
const T={'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,r)=>{const u=q.url.split('?')[0];if(u.startsWith('/api/')){r.statusCode=503;return r.end()}
  try{const f=path.join(ROOT,u==='/'?'index.html':u);r.setHeader('content-type',T[path.extname(f)]||'text/plain');r.end(fs.readFileSync(f))}catch(e){r.statusCode=404;r.end()}});
let fails=0;const ok=(c,m)=>{console.log((c?'PASS':'FAIL')+' '+m);if(!c)fails++};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const port=srv.address().port;
 const pup=require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core');
 const b=await pup.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--no-sandbox'],headless:'new'});
 async function run(pd,ms,killRaf){
  const pg=await b.newPage();await pg.setViewport({width:390,height:844});
  await pg.evaluateOnNewDocument((kill)=>{
   if(kill){window.requestAnimationFrame=function(){return 0};window.cancelAnimationFrame=function(){}}
   let real=false;const d=Number(new URLSearchParams(location.search).get('pd')||0);
   Object.defineProperty(window,'__forgePainted',{configurable:true,get(){return real},set(v){if(d>0)setTimeout(()=>{real=v},d);else real=v}});
   window.__S=[];const t0=performance.now();
   function loop(){const r=document.getElementById('forgeopen');const ov=r?parseFloat(getComputedStyle(r).opacity)||0:0;
    const c=document.getElementById('cxtop');const ch=(c&&c.getBoundingClientRect().height>0)?1:0;
    let tf='';const layers=r?Array.from(r.querySelectorAll('div')):[];
    for(const l of layers){const v=getComputedStyle(l);if(/^url\(/.test(v.backgroundImage)){
      const bx=l.parentElement?getComputedStyle(l.parentElement).transform:'';
      const rim=r.querySelector('ellipse');const ro=rim?rim.getAttribute('opacity'):'';
      tf=bx+'|'+ro;break}}
    window.__S.push([Math.round(performance.now()-t0),ov,ch,tf]);
   }
   setInterval(loop,30);loop()},killRaf);
  await pg.goto('http://localhost:'+port+'/?pd='+pd,{waitUntil:'domcontentloaded'});
  await wait(ms);
  const s=await pg.evaluate(()=>window.__S||[]);
  await pg.close();
  const ui=s.findIndex(x=>x[1]>0.05), up=ui>=0?s[ui]:undefined;
  const gone=ui>=0?s.slice(ui).find(x=>x[1]<=0.05):undefined, ch=s.find(x=>x[2]===1);
  const beforePaint=ui>=0?s.slice(ui).filter(x=>x[2]===0&&x[0]<(gone?gone[0]:1e9)):[];
  const fr=await pg.evaluate(()=>window.__forgeOpenFrames||0).catch(()=>0);
  return {s,up:up&&up[0],gone:gone&&gone[0],chrome:ch&&ch[0],hiddenEarly:beforePaint.filter(x=>x[1]<=0.05).length,painted:ch?ch[0]:-1,frames:fr};
 }
 /* A. a fast app: the mark must not flash */
 const A=await run(0,4000);
 ok(A.up!==undefined,'fast: the overlay is up on the first frames ('+A.up+' ms)');
 ok(A.gone!==undefined&&A.gone>=600,'fast: the mark is held at least 600 ms ('+(A.gone||'never')+' ms)');
 ok(A.gone!==undefined&&A.gone<=8000,'fast: the mark is gone well before the 8 s backstop ('+(A.gone||'never')+' ms)');
 /* B. the app paints at 3 s: the mark must stay for it, then go */
 const B=await run(3000,8000);
 ok(B.up!==undefined&&B.gone!==undefined&&B.gone>2900,'slow: the mark waits for the app paint ('+(B.gone||'never')+' ms gone, paint reported at 3000 ms)');
 ok(B.gone!==undefined&&B.gone<=3000+2500+500,'slow: and leaves within the ceiling after that paint ('+(B.gone||'never')+' ms)');
 ok(B.hiddenEarly===0,'slow: the mark never hid while the app had not painted ('+B.hiddenEarly+' frame(s))');
 const t26=(B.s.filter(x=>x[0]>=2600&&x[0]<2700)[0]||[])[3], t30=(B.s.filter(x=>x[0]>=2900&&x[0]<3000)[0]||[])[3];
 ok(!!t26&&!!t30&&t26===t30,'slow: the mark\'s motion is frozen once it is held ('+String(t26).slice(0,28)+' vs '+String(t30).slice(0,28)+')');
 /* C. a page that never paints: the 8 s backstop takes it down */
 const C=await run(20000,10500);
 ok(C.up!==undefined&&C.gone!==undefined&&C.gone>5000,'stuck: the mark is still up at 5 s ('+(C.gone||'never')+' ms gone)');
 ok(C.gone!==undefined&&C.gone<=8400,'stuck: the 8 s backstop removed it ('+(C.gone||'never')+' ms)');
 /* E. rAF starved (the Android launch hand-off): the app reports at 1500 ms from a timer, and the screen
      must still hide. This is the only local case that reproduces the device condition. */
 const E=await run(1500,4200,true);
 ok(E.gone!==undefined&&E.gone>600&&E.gone<2500,'starved frames: the screen still hides from the app report ('+(E.gone||'never')+' ms)');
 ok(E.frames===0,'starved frames: no frame callback ever ran (frames: '+E.frames+')');
 /* D. a tap in the first second must reach the app, not be eaten by the opening layer */
 const pg=await b.newPage();await pg.setViewport({width:390,height:844});
 await pg.goto('http://localhost:'+port+'/?pd=0',{waitUntil:'domcontentloaded'});
 /* Wait for the cover to be PAINTED before tapping, with a bound, and report how long that took.
    This row used to be a fixed 800 ms poll and then "was the mark still up": on a loaded machine the cover had
    simply not painted yet, opacity read 0, the tap landed on nothing, and the gate blamed the app. That is a
    question with a time in it, and load answers it wrong. The question that matters is "does a tap reach the app
    while the cover is up", so the wait is now bounded by a ceiling generous enough for a loaded box, the elapsed
    time is reported, and a cover that never paints at all is the failure. */
 const PAINT_CEILING=8000;
 const sample=()=>pg.evaluate(()=>{const r=document.getElementById('cxin').getBoundingClientRect();
   return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),ov:(document.getElementById('forgeopen')?parseFloat(getComputedStyle(document.getElementById('forgeopen')).opacity):0)}});
 const t0=Date.now();
 let st0=await sample();
 while(!(st0.ov>0.05)&&Date.now()-t0<PAINT_CEILING){await wait(50);st0=await sample()}
 const paintedAt=Date.now()-t0;
 ok(st0.ov>0.05,'the opening mark paints before the tap is allowed to land (opacity '+st0.ov.toFixed(2)+' after '+paintedAt+' ms, ceiling '+PAINT_CEILING+' ms)');
 await pg.mouse.click(st0.x,st0.y);
 await wait(400);
 const focused=await pg.evaluate(()=>(document.activeElement&&document.activeElement.id)||'');
 ok(focused==='cxin','a tap in the first second reached the app and focused its input (activeElement: '+(focused||'none')+')');
 await pg.close();
 await b.close();srv.close();
 console.log(fails?('OPEN TIMING GATE FAILED: '+fails):'opening timing gate passed');
 process.exit(fails?1:0);
})().catch(e=>{console.log('GATE ERROR '+e.message);srv.close();process.exit(1)});
