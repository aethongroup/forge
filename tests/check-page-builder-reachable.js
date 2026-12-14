/* Can a person reach the page builder?
   Every earlier check drove the builder directly, so a panel living in a container nobody opens passed
   all of them. This one starts where a person starts, follows the surface the UI actually offers, and
   fails unless the builder is visible from there.

   Run: node tests/check-page-builder-reachable.js
   Env: PPT (puppeteer-core path), CHROME, FORGE_PUBLIC (directory to serve, default ../public)
   Exit: 0 reachable, 1 not reachable, 3 could not measure (no puppeteer/chrome). */
const http=require('http'),fs=require('fs'),path=require('path');
let puppeteer;try{puppeteer=require(process.env.PPT||'puppeteer-core')}catch(e){console.log('cannot measure: puppeteer-core not found (3)');process.exit(3)}
const root=process.env.FORGE_PUBLIC||path.join(__dirname,'..','public');
const mt={'.html':'text/html','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,r)=>{const u=q.url.split('?')[0];if(u.startsWith('/api/')){r.statusCode=503;return r.end('{}')}
 try{const f=path.join(root,u==='/'?'index.html':u);r.setHeader('content-type',mt[path.extname(f)]||'text/plain');r.end(fs.readFileSync(f))}catch(e){r.statusCode=404;r.end()}}).listen(0);
const sleep=t=>new Promise(r=>setTimeout(r,t));
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);return c};
(async()=>{
  let b;try{b=await puppeteer.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']})}
  catch(e){console.log('cannot measure: chrome would not launch (3): '+e.message);process.exit(3)}
  const p=await b.newPage();await p.setViewport({width:390,height:844});
  const errs=[];p.on('pageerror',e=>errs.push(String(e).slice(0,120)));
  await p.goto('http://127.0.0.1:'+srv.address().port+'/',{waitUntil:'domcontentloaded',timeout:60000});
  await sleep(6000);
  let pass=true;
  pass=ok(await p.evaluate(()=>{try{startApp('notes','Reachability');return !!window.site}catch(e){return false}}),'a project exists, built through the app\'s own entry')&&pass;
  await sleep(1500);
  // the surface a person gets: the Files button that is on screen, not a hidden tab
  // the Files button on screen: by id first, so the check does not depend on the interface language
  const opened=await p.evaluate(()=>{const by=document.getElementById('tbfi');
    if(by&&by.offsetParent!==null){by.click();return 'clicked tbfi'}
    const c=[...document.querySelectorAll('button,.chip')].filter(x=>/^files$/i.test((x.textContent||'').trim())&&x.offsetParent!==null);
    if(!c.length)return 'no visible Files button';c[0].click();return 'clicked '+c[0].id});
  pass=ok(opened.startsWith('clicked'),'the Files button a person sees is on screen ('+opened+')')&&pass;
  await sleep(2000);
  const seen=await p.evaluate(()=>{const el=document.querySelector('#fpagebuilder');
    if(!el)return {there:false};
    const r=el.getBoundingClientRect();
    return {there:true, inOverlay:!!el.closest('#ovfi'), h:Math.round(r.height), w:Math.round(r.width),
      visible:el.checkVisibility?el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}):(r.height>0),
      rows:document.querySelectorAll('#fpbblocks > div').length,
      inspectorEnabled:(()=>{const t=document.getElementById('fpbtext');return t?!t.disabled:false})()}});
  pass=ok(seen.there===true,'the page builder exists')&&pass;
  pass=ok(!!seen.inOverlay,'it is inside the Files surface a person opened (#ovfi)')&&pass;
  pass=ok(seen.w>0&&seen.h>0,'it has a real box on screen ('+seen.w+'x'+seen.h+')')&&pass;
  pass=ok(seen.visible===true,'it is visible, not merely present')&&pass;
  pass=ok(seen.rows>0,'it lists the page\'s blocks ('+seen.rows+')')&&pass;
  // and it is usable from there: selecting a block must enable the inspector
  if(seen.rows>0){await p.evaluate(()=>{document.querySelector('#fpbblocks > div button.chip.sm').click()});await sleep(300)}
  pass=ok(seen.rows>0 && await p.evaluate(()=>{const t=document.getElementById('fpbtext');return t?!t.disabled:false}),'selecting a block from that surface enables the inspector')&&pass;
  /* The other side of the guard: a website project's files are generated and read-only, so the builder
     must not appear there. A panel that shows up where it cannot save is the same defect as one that
     cannot be reached. */
  await p.evaluate(()=>{const s=window.site;s.kind='site';s.pages=[{title:'Home',slug:'index',secs:[]}];s.over=null;s.extra=null;
    if(typeof preview==='function')preview();});
  await p.evaluate(()=>{const by=document.getElementById('tbfi');if(by&&by.offsetParent!==null)by.click()});
  await sleep(1200);
  const siteCase=await p.evaluate(()=>{const el=document.getElementById('fpagebuilder');
    const r=el?el.getBoundingClientRect():null;
    return {there:!!el, shown: el? (el.checkVisibility?el.checkVisibility({checkVisibilityCSS:true}):(r.height>0)) : false};});
  pass=ok(!siteCase.shown,'a website project does not show the builder, whose files are generated and read-only')&&pass;
  pass=ok(errs.length===0,'no JS errors '+errs.join('|'))&&pass;
  console.log(pass?'PAGE BUILDER IS REACHABLE':'PAGE BUILDER IS NOT REACHABLE');
  await b.close();srv.close();process.exit(pass?0:1);
})().catch(e=>{console.log('FAIL '+e.message);process.exit(1)});
