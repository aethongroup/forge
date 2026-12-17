#!/usr/bin/env node
/* Does "new" ask before it throws the open project away, and does the question tell the truth?
 *
 * Measured before writing a word of copy: the open project is already in forge-projects (My projects)
 * before the press and still there after it, so it is not lost - only forge-cur is cleared. The dialog
 * therefore says it stays in My projects, and the press only happens on OK.
 *
 * Checks: pressing new with a site open opens a dialog and does NOT clear the site; cancel keeps the site
 * and the stored project; OK clears forge-cur and the stored project is still in forge-projects.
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
/* New is not always a visible button: at phone widths the toolbar folds it into the ⋯ menu
 * (#tbmore opens #tbpop). Pressing #tbnw without opening that menu finds a 0x0 node, which is what
 * this gate reported as "Node is either not clickable or not an Element" - the control was there,
 * behind a menu, and the gate was pressing a closed one. So press the path a person presses, and
 * say which path it took. */
async function pressNew(p){
 const box=()=>p.evaluate(()=>{const e=document.getElementById('tbnw');if(!e)return null;const r=e.getBoundingClientRect();
  return {w:Math.round(r.width),h:Math.round(r.height),off:!!e.offsetParent}});
 let b=await box();
 if(b&&b.w>0&&b.off){await p.click('#tbnw');return 'direct'}
 const more=await p.evaluate(()=>{const e=document.getElementById('tbmore');if(!e)return null;const r=e.getBoundingClientRect();
  return r.width>0&&r.height>0?{x:r.x+r.width/2,y:r.y+r.height/2}:null});
 if(!more)throw new Error('New is not visible and the ⋯ menu trigger #tbmore is not visible either');
 await p.mouse.click(more.x,more.y);await new Promise(r=>setTimeout(r,400));
 b=await box();
 if(!b||b.w<=0||!b.off)throw new Error('pressing #tbmore did not reveal New (#tbnw is still '+JSON.stringify(b)+')');
 await p.click('#tbnw');return 'from the ⋯ menu';
}
(async()=>{
 const {s,port}=await serve();const base='http://127.0.0.1:'+port+'/';
 const b=await puppeteer.launch({executablePath:CHROME,headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
 let bad=0;const ck=(ok,m)=>{if(!ok){bad++;console.log('FAIL '+m)}else console.log('PASS '+m)};
 try{
  const cx=await b.createBrowserContext();const p=await cx.newPage();await p.setViewport({width:Number(process.env.VW||390),height:Number(process.env.VH||844)});
  const errs=[];p.on('pageerror',e=>errs.push(String(e).slice(0,120)));
  await p.goto(base,{waitUntil:'load'});await new Promise(r=>setTimeout(r,1300));
  await p.click('#cxin');await p.type('#cxin','A restaurant website called Nile');await p.keyboard.press('Enter');
  await new Promise(r=>setTimeout(r,2800));
  const stored=await p.evaluate(()=>!!(localStorage.getItem('forge-projects')||'').includes('Nile'));
  ck(stored,'the open project is in My projects before the press');
  console.log('note: New pressed '+await pressNew(p));await new Promise(r=>setTimeout(r,700));
  const d=await p.evaluate(()=>{const d=document.getElementById('askdlg');return {open:!!d,text:d?d.innerText.replace(/\s+/g,' ').slice(0,120):'',site:!!window.site}});
  ck(d.open,'pressing new asks first');
  ck(/My projects|مشاريعي/.test(d.text),'the question says the project stays in My projects ('+JSON.stringify(d.text.slice(0,70))+')');
  ck(d.site,'and nothing was cleared while the question is open');
  // cancel
  await p.evaluate(()=>{const d=document.getElementById('askdlg');const bs=d?d.querySelectorAll('button'):[];for(const x of bs)if(/cancel|إلغاء/i.test(x.textContent))x.click()});
  await new Promise(r=>setTimeout(r,500));
  ck(await p.evaluate(()=>!!window.site),'cancel keeps the site open');
  ck(await p.evaluate(()=>!!(localStorage.getItem('forge-cur')||'')),'cancel keeps forge-cur');
  // confirm
  console.log('note: New pressed '+await pressNew(p));await new Promise(r=>setTimeout(r,600));
  await p.evaluate(()=>{const d=document.getElementById('askdlg');const bs=d?d.querySelectorAll('button'):[];for(const x of bs)if(/^(OK|موافق)$/i.test(x.textContent.trim()))x.click()});
  await new Promise(r=>setTimeout(r,2200));
  ck(await p.evaluate(()=>!localStorage.getItem('forge-cur')),'OK starts the new project (forge-cur cleared)');
  ck(await p.evaluate(()=>!!(localStorage.getItem('forge-projects')||'').includes('Nile')),'and the old project is still in My projects afterwards');
  ck(errs.length===0,'no uncaught error'+(errs.length?' - '+JSON.stringify(errs):''));
  await cx.close();
 }finally{await b.close();s.close()}
 console.log(bad?('FAILED '+bad):'OK all checks');
 process.exit(bad?1:0);
})().catch(e=>{console.log('NOT RUN: '+e.message.split('\n')[0]);process.exit(3)});
