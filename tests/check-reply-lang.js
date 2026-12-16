#!/usr/bin/env node
/* Does the chat answer in the language the person wrote in?
 *
 * The defect: an Arabic description typed while the interface was still English got back "Done. This is
 * the basic template..." in English. The first sentence the product says to an Arabic user was in another
 * language.
 *
 * The rule: the reply follows the words, not the interface toggle. So the same English interface must give
 * an Arabic reply to Arabic words and an English reply to English words - the English case is the control,
 * and a fix that answered in Arabic whenever anything was Arabic fails it.
 *
 * The flow here is byte-for-byte the harness that was measured stable across five runs (three probe runs
 * and a with-wrapper/without-wrapper comparison, both ending with the reply present): fresh browser
 * context, 1.2s after load, click the composer, type, Enter, wait 5s, read #cxlog children[2]. Two earlier
 * versions of this file used a different flow and disagreed with the probe; that disagreement was the
 * instrument, not the product, and this file is now the instrument that agreed.
 *
 * Preconditions fail loudly if the log does not hold three messages, so this cannot pass by reading the
 * greeting or the person's own message.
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
const AR=/[\u0600-\u06FF]/,EN_DONE=/basic template/i;
function serve(){return new Promise(res=>{const s=http.createServer((q,r)=>{const u=q.url.split('?')[0];
 if(u==='/api/ai-status'){r.writeHead(200,{'content-type':'application/json'});return r.end('{"ok":true,"backends":3}')}
 let f=path.join(PUB,decodeURIComponent(u));if(f.endsWith('/'))f+='index.html';
 fs.readFile(f,(e,b)=>{if(e){r.writeHead(404);return r.end('no')}r.writeHead(200,{'content-type':T[path.extname(f)]||'application/octet-stream'});r.end(b)})});s.listen(0,'127.0.0.1',()=>res({s,port:s.address().port}))})}
async function build(b,base,desc){
 const cx=await b.createBrowserContext();const p=await cx.newPage();await p.setViewport({width:390,height:844});
 /* A harness that applies a patch must fail on the patched page's uncaught errors before it measures
    anything. A fix that throws otherwise masquerades as the product misbehaving: that is exactly how a
    ReferenceError in this file's own helper read as "the reply is sometimes lost" for an hour. */
 const pageErrs=[];p.on('pageerror',e=>pageErrs.push(String(e).slice(0,140)));
 await p.goto(base,{waitUntil:'load'});await new Promise(r=>setTimeout(r,1200));
 await p.click('#cxin');await p.type('#cxin',desc);await p.keyboard.press('Enter');
 await new Promise(r=>setTimeout(r,5000));
 const read=()=>p.evaluate(()=>{const k=document.getElementById('cxlog').children;
   return {site:!!window.site,n:k.length,cls:k[2]?k[2].className:'',text:k[2]?(k[2].innerText||'').trim():'',chat:(window.CHAT||[]).length}});
 const a=await read();await new Promise(r=>setTimeout(r,1500));const c=await read();
 await cx.close();a.errs=pageErrs;c.errs=pageErrs;return {a,c,errs:pageErrs};
}
(async()=>{
 const {s,port}=await serve();const base='http://127.0.0.1:'+port+'/';
 const b=await puppeteer.launch({executablePath:CHROME,headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
 let bad=0;const ck=(ok,m)=>{if(!ok){bad++;console.log('FAIL '+m)}else console.log('PASS '+m)};
 const pre=(r,who)=>{ck(r.errs.length===0,who+': no uncaught error on the page'+(r.errs.length?' - '+JSON.stringify(r.errs):''));
   const ok=r.site&&r.n>=3&&/\ba\b/.test(r.cls)&&r.text.length>20&&r.chat>=3;
   ck(ok,who+': the reply is where it is supposed to be ('+r.n+' children, third "'+r.cls+'", '+r.text.length+' chars, CHAT '+r.chat+')');return ok};
 try{
  const x=await build(b,base,'موقع لمخبز اسمه سنابل، بنبيع خبز بلدي وكرواسون');
  if(pre(x.a,'AR words')){
   ck(x.c.text===x.a.text,'the reply is unchanged 1.5s later ('+x.a.text.length+' chars)');
   ck(AR.test(x.a.text),'Arabic words -> Arabic reply ('+JSON.stringify(x.a.text.slice(0,40))+')');
   ck(!EN_DONE.test(x.a.text),'the English template sentence is not the answer to Arabic words');
  }
  const y=await build(b,base,'A bakery called Bread and Butter, we sell sourdough and croissants');
  if(pre(y.a,'control: EN words')){
   ck(!AR.test(y.a.text),'control: English words -> English reply ('+JSON.stringify(y.a.text.slice(0,40))+')');
   ck(EN_DONE.test(y.a.text),'control: an English description still gets the English template sentence');
  }
 }finally{await b.close();s.close()}
 console.log(bad?('FAILED '+bad):'OK all checks');
 process.exit(bad?1:0);
})().catch(e=>{console.log('NOT RUN: '+e.message.split('\n')[0]);process.exit(3)});
