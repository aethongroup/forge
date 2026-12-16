#!/usr/bin/env node
/* Can a person find publish without reading?
 *
 * The defect: at 390x844 the toolbar took four rows - about 40% of the screen - on every screen, and the
 * preview card was clipped by the composer. The acceptance line is not "does it fit": it is that the
 * actions that matter are visible without hunting, and the rest are still reachable in one press.
 *
 * Checks, at 390x844 and 320x720: the toolbar is one row, publish/preview/files/undo are visible and inside
 * the viewport, the toolbar takes less than a fifth of the screen, nothing scrolls sideways, and every
 * secondary action is reachable and hit-testable after opening the menu.
 *
 * Exit codes: 0 as specified, 1 wrong, 3 could not measure.
 */
'use strict';
const http=require('http'),fs=require('fs'),path=require('path');
const PUB=path.resolve(__dirname,'../public');
let puppeteer;try{puppeteer=require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core')}catch(e){console.log('NOT RUN: puppeteer-core not found');process.exit(3)}
const CHROME=process.env.CHROME||'/usr/bin/google-chrome';
if(!fs.existsSync(CHROME)){console.log('NOT RUN: no Chrome at '+CHROME);process.exit(3)}
const T={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png'};
function serve(){return new Promise(res=>{const s=http.createServer((q,r)=>{const u=q.url.split('?')[0];
 if(u==='/api/ai-status'){r.writeHead(200,{'content-type':'application/json'});return r.end('{"ok":true,"backends":3}')}
 let f=path.join(PUB,decodeURIComponent(u));if(f.endsWith('/'))f+='index.html';
 fs.readFile(f,(e,b)=>{if(e){r.writeHead(404);return r.end('no')}r.writeHead(200,{'content-type':T[path.extname(f)]||'application/octet-stream'});r.end(b)})});s.listen(0,'127.0.0.1',()=>res({s,port:s.address().port}))})}
(async()=>{
 const {s,port}=await serve();const base='http://127.0.0.1:'+port+'/';
 const b=await puppeteer.launch({executablePath:CHROME,headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
 let bad=0;const ck=(ok,m)=>{if(!ok){bad++;console.log('FAIL '+m)}else console.log('PASS '+m)};
 try{
  for(const [w,h] of [[390,844],[320,720]]){
   const cx=await b.createBrowserContext();const p=await cx.newPage();await p.setViewport({width:w,height:h});
   const errs=[];p.on('pageerror',e=>errs.push(String(e).slice(0,120)));
   await p.goto(base,{waitUntil:'load'});await new Promise(r=>setTimeout(r,1300));
   await p.click('#cxin');await p.type('#cxin','A restaurant website called Nile');await p.keyboard.press('Enter');
   await new Promise(r=>setTimeout(r,2600));
   const m=await p.evaluate(()=>{
     const t=document.getElementById('cxtools'),r=t.getBoundingClientRect();
     const box=id=>{const e=document.getElementById(id);if(!e)return null;const b=e.getBoundingClientRect();
       return {w:Math.round(b.width),h:Math.round(b.height),top:Math.round(b.top),bottom:Math.round(b.bottom),
         inView:b.width>0&&b.height>0&&b.top>=0&&b.bottom<=window.innerHeight}};
     return {toolH:Math.round(r.height),rows:Math.round(r.height/44),vp:window.innerHeight,
       overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
       publish:box('tbpb'),preview:box('tbpv'),files:box('tbfi'),undo:box('tbun'),more:box('tbmore'),
       moved:['cxacct','tbnw','cxset','wabt','stb'].map(id=>({id,inDom:!!document.getElementById(id)}))};
   });
   const tag=w+'x'+h;
   ck(errs.length===0,tag+': no uncaught error'+(errs.length?' - '+JSON.stringify(errs):''));
   ck(m.toolH<=60,tag+': the toolbar is one row ('+m.toolH+'px, about '+m.rows+' rows)');
   ck(m.toolH/m.vp<0.2,tag+': it takes '+(100*m.toolH/m.vp).toFixed(0)+'% of the screen, under a fifth');
   ck(!!m.publish&&m.publish.inView,tag+': publish is visible without scrolling');
   ck(!!m.preview&&m.preview.inView&&!!m.files&&m.files.inView&&!!m.undo&&m.undo.inView,tag+': preview, files and undo are visible too');
   ck(m.overflow===0,tag+': nothing scrolls sideways ('+m.overflow+'px)');
   ck(!!m.more&&m.more.inView,tag+': there is a menu button');
   const reach=await p.evaluate(()=>{const b=document.getElementById('tbmore');if(!b)return {no:1};b.click();
     const pop=document.getElementById('tbpop');if(!pop)return {nopop:1};
     const open=pop.classList.contains('on');
     const out=['cxacct','tbnw','cxset','wabt','stb'].map(id=>{const e=document.getElementById(id);
       if(!e)return id+':missing';const r=e.getBoundingClientRect();
       const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
       return id+':'+(r.width>0&&r.height>0&&(hit===e||e.contains(hit))?'ok':'unreachable')});
     return {open,out}});
   ck(reach.open===true,tag+': the menu opens');
   if(reach.out)ck(reach.out.every(x=>/ok$/.test(x)),tag+': every secondary action is reachable ('+reach.out.join(', ')+')');
   await cx.close();
  }
 }finally{await b.close();s.close()}
 console.log(bad?('FAILED '+bad):'OK all checks');
 process.exit(bad?1:0);
})().catch(e=>{console.log('NOT RUN: '+e.message.split('\n')[0]);process.exit(3)});
