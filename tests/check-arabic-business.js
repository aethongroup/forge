#!/usr/bin/env node
/* Does an Arabic business description build from one message?
 *
 * The defect this exists for: "محل ملابس اسمه الأناقة" built nothing. The app judged it "not simple"
 * (simple() fell back to website words only after the app patterns missed) and answered with the AI
 * offer instead of building, so the commonest Egyptian word for a shop was the one that did not work.
 *
 * The app is loaded from the public/ directory itself, never from a lone copy of index.html: it will
 * not wire its chat handlers unless its i18n siblings are beside it, and a copy in /tmp silently does
 * nothing. That mistake once read as the app's bug.
 *
 * Exit codes: 0 every phrase built, 1 a phrase did not, 3 could not measure (no Chrome or puppeteer).
 * Usage: node tests/check-arabic-business.js [--base http://127.0.0.1:8099/]
 */
'use strict';
const http=require('http'), fs=require('fs'), path=require('path'), os=require('os');
const ROOT=path.resolve(__dirname,'..');
const PUB=path.join(ROOT,'public');
let puppeteer;
try{ puppeteer=require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core'); }
catch(e){ console.log('NOT RUN: puppeteer-core not found ('+e.message.split('\n')[0]+')'); process.exit(3); }
const CHROME=process.env.CHROME||'/usr/bin/google-chrome';
if(!fs.existsSync(CHROME)){ console.log('NOT RUN: no Chrome at '+CHROME); process.exit(3); }

// Phrases that name a business. Each must produce a site from one message, with no second press.
const BUILD=[
  ['محل ملابس اسمه الأناقة','shop'],
  ['محل حلويات اسمه النخلة','shop'],
  ['محل عطور اسمه ريمان','shop'],
  ['دكان بقالة اسمه أبو خالد','shop'],
  ['مطعم اسمه النيل','food'],
  ['كافيه اسمه سمارت','food'],
  ['صيدلية اسمه النور','clinic'],
  ['متجر ملابس اسمه الأناقة','shop'],
  ['A clothes shop called Elegance','shop'],
  ['A bakery called Golden Crust','food']
];
// Phrases that name nothing: the app may ask for a name, but it must not answer with the AI offer.
const NOOFFER=['محل ملابس','دكان بقالة'];
// The AI offer exists on purpose: a description that names no business at all cannot be honoured by a
// fixed template, and offering is the honest answer. These must still get the offer, or the fix above
// has simply turned the offer off and the next rich description will be silently flattened into a template.
const CONTROL=['a system that tracks everything I do every day and shows me charts about it',
               'something that organizes my whole archive by date and client with search and notes'];

const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript','.json':'application/json','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.woff2':'font/woff2'};
function serve(){
  return new Promise(res=>{
    const s=http.createServer((req,rep)=>{
      const u=decodeURIComponent(req.url.split('?')[0]);
      // The shipped site answers /api/ai-status with ok:true and a backend count, so the app knows AI
      // exists and leaves it off until the person turns it on. That is the state the defect lives in:
      // AI available, not enabled, so a message that is judged "not simple" gets the offer instead of
      // a build. A test that serves 404 here tests a state no visitor is ever in and passes while the
      // site is broken.
      if(u==='/api/ai-status'){rep.writeHead(200,{'content-type':'application/json'});return rep.end('{"ok":true,"backends":3}')}
      if(u==='/api/health'){rep.writeHead(200,{'content-type':'application/json'});return rep.end('{"service":"forge","build":"test","ok":true}')}
      let f=path.join(PUB,u==='/'?'index.html':u);
      if(!f.startsWith(PUB)){rep.writeHead(403);return rep.end()}
      fs.readFile(f,(e,d)=>{ if(e){rep.writeHead(404);return rep.end('no')} rep.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'});rep.end(d)});
    });
    s.listen(0,'127.0.0.1',()=>res({srv:s,base:'http://127.0.0.1:'+s.address().port+'/'}));
  });
}
const OFFER=/(Basic mode builds from fixed templates|الوضع الأساسي بيبني من قوالب ثابتة)/;
async function ask(browser,base,text){
  const ctx=await browser.createBrowserContext();
  const p=await ctx.newPage();
  await p.setViewport({width:390,height:844});
  const errs=[]; p.on('pageerror',e=>errs.push(String(e).slice(0,120)));
  await p.goto(base,{waitUntil:'load',timeout:30000});
  await new Promise(r=>setTimeout(r,500));
  await p.type('#cxin',text);
  await p.keyboard.press('Enter');
  await new Promise(r=>setTimeout(r,900));
  const out=await p.evaluate(()=>{
    const log=document.getElementById('cxlog');
    return {site:window.site?{type:window.site.type,name:window.site.name,pages:(window.site.pages||[]).length}:null,
            log:log?log.innerText:''};
  });
  await ctx.close();
  out.offered=OFFER.test(out.log||'');
  out.errs=errs;
  return out;
}
(async()=>{
  const argBase=process.argv.indexOf('--base');
  let srv=null, base=argBase>0?process.argv[argBase+1]:null;
  if(!base){ const s=await serve(); srv=s.srv; base=s.base; }
  const browser=await puppeteer.launch({executablePath:CHROME,headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
  let bad=0, ran=0;
  console.log('base: '+base);
  for(const [text,want] of BUILD){
    const r=await ask(browser,base,text); ran++;
    const ok=!!r.site&&!r.offered;
    if(!ok)bad++;
    console.log((ok?'ok   ':'FAIL ')+JSON.stringify(text)+' -> '+(r.site?('built '+r.site.type+' "'+r.site.name+'" '+r.site.pages+' page(s)'):'nothing built')+(r.offered?' [answered with the AI offer]':'')+(want&&r.site&&r.site.type!==want?' [type '+r.site.type+', expected '+want+']':''));
  }
  for(const text of NOOFFER){
    const r=await ask(browser,base,text); ran++;
    const ok=!r.offered;
    if(!ok)bad++;
    console.log((ok?'ok   ':'FAIL ')+JSON.stringify(text)+' -> '+(r.site?('built '+r.site.type):'asked for a name')+(r.offered?' [answered with the AI offer]':''));
  }
  for(const text of CONTROL){
    const r=await ask(browser,base,text); ran++;
    const ok=r.offered&&!r.site;
    if(!ok)bad++;
    console.log((ok?'ok   ':'FAIL ')+'[control] '+JSON.stringify(text)+' -> '+(r.site?('built '+r.site.type+' instead of offering'):'offered'));
  }
  await browser.close(); if(srv)srv.close();
  console.log('arabic business: '+ran+' phrase(s), '+(ran-bad)+' ok, '+bad+' failed');
  process.exit(bad?1:0);
})().catch(e=>{ console.log('NOT RUN: '+e.message); process.exit(3); });
