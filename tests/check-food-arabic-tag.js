#!/usr/bin/env node
/* The restaurant template's Arabic headline, in the built site.
 *
 * The defect: the food template said "{name}: اتذوق الفرق" - "اتذوق" is not a word here; the imperative
 * of تذوّق is "تذوّق". A wrong word in the one line every Arabic restaurant site opens with.
 *
 * Checks the built project's own hero title, not the source string: the string could be right and the
 * site could still render the old one from a stale pack.
 *
 * Exit codes: 0 right, 1 wrong, 3 could not measure.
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
 let bad=0;
 const check=(ok,m)=>{if(!ok){bad++;console.log('FAIL '+m)}else console.log('PASS '+m)};
 try{
  const cx=await b.createBrowserContext();const p=await cx.newPage();await p.setViewport({width:390,height:844});
  await p.goto(base,{waitUntil:'load'});await new Promise(r=>setTimeout(r,1300));
  await p.click('#cxin');await p.type('#cxin','موقع لمطعم اسمه النيل');await p.keyboard.press('Enter');
  await new Promise(r=>setTimeout(r,2800));
  const h1=await p.evaluate(()=>{const w=window.site;return w&&w.pages[0].secs[0]?w.pages[0].secs[0].d.title:''});
  check(/تذوّق الفرق/.test(h1),'the Arabic food headline is تذوّق الفرق ('+JSON.stringify(String(h1).slice(0,30))+')');
  check(!/اتذوق/.test(h1),'the old اتذوق is gone from the built site');
  check(/النيل/.test(h1),'the headline still carries the person\'s own name');
  await cx.close();
 }finally{await b.close();s.close()}
 console.log(bad?('FAILED '+bad):'OK all checks');
 process.exit(bad?1:0);
})().catch(e=>{console.log('NOT RUN: '+e.message.split('\n')[0]);process.exit(3)});
