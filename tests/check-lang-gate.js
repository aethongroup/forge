#!/usr/bin/env node
/* Does the AI consent dialog say why it appeared when it appears for languages?
 *
 * The defect this exists for: Files -> "🌐 Languages" opened a dialog headed "Turn on Forge AI?" whose
 * text was entirely about AI and never mentioned languages. A person who pressed a button about
 * languages was asked to consent to something else, with nothing connecting the two. The chat explains
 * it only after the fact, and only when the AI backend answers.
 *
 * The fix under test is a reason argument: aiGate("lang") prepends one sentence naming languages and
 * machine translation; every other caller of aiGate() must NOT get that sentence, or the sentence is
 * noise that appears everywhere and means nothing.
 *
 * Exit codes: 0 both paths as specified, 1 one path wrong, 3 could not measure.
 * Usage: node tests/check-lang-gate.js
 */
'use strict';
const http=require('http'), fs=require('fs'), path=require('path');
const ROOT=path.resolve(__dirname,'..'), PUB=path.join(ROOT,'public');
let puppeteer;
try{ puppeteer=require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core'); }
catch(e){ console.log('NOT RUN: puppeteer-core not found ('+e.message.split('\n')[0]+')'); process.exit(3); }
const CHROME=process.env.CHROME||'/usr/bin/google-chrome';
if(!fs.existsSync(CHROME)){ console.log('NOT RUN: no Chrome at '+CHROME); process.exit(3); }
const TYPES={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
function serve(){
  return new Promise(res=>{
    const s=http.createServer((q,r)=>{
      if(q.url.split('?')[0]==='/api/ai-status'){r.writeHead(200,{'content-type':'application/json'});return r.end('{"ok":true,"backends":3}')}
      let f=path.join(PUB,decodeURIComponent(q.url.split('?')[0]));if(f.endsWith('/'))f+='index.html';
      fs.readFile(f,(e,b)=>{if(e){r.writeHead(404);return r.end('no')}r.writeHead(200,{'content-type':TYPES[path.extname(f)]||'application/octet-stream'});r.end(b)});
    });s.listen(0,'127.0.0.1',()=>res({s,port:s.address().port}));
  });
}
const WHY=/adding languages means translating/i, AR=/إضافة لغات معناها ترجمة كل نص/;
(async()=>{
  const src=fs.readFileSync(path.join(PUB,'index.html'),'utf8');
  const fails=[];
  if(!AR.test(src))fails.push('the Arabic sentence is missing from the source');
  const {s,port}=await serve();
  const base='http://127.0.0.1:'+port+'/';
  const b=await puppeteer.launch({executablePath:CHROME,headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
  let ok=0,bad=0;
  try{
    const p=await b.newPage();await p.setViewport({width:390,height:844});
    const errs=[];p.on('pageerror',e=>errs.push(String(e).slice(0,120)));
    await p.goto(base,{waitUntil:'load'});await new Promise(r=>setTimeout(r,1200));
    await p.evaluate(()=>{try{localStorage.removeItem('forge-aiconsent')}catch(e){}});
    await p.click('#cxin');await p.type('#cxin','A restaurant website called Nile');await p.keyboard.press('Enter');
    await new Promise(r=>setTimeout(r,2400));
    await p.click('#tbfi');await new Promise(r=>setTimeout(r,1200));
    await p.click('#lgb');await new Promise(r=>setTimeout(r,1200));
    const d1=await p.evaluate(()=>{const d=document.getElementById('aicdlg');return d?d.innerText:''});
    if(!d1){bad++;console.log('FAIL languages: no dialog appeared at all')}
    else if(!WHY.test(d1)){bad++;console.log('FAIL languages: dialog does not name languages -> '+JSON.stringify(d1.slice(0,160)))}
    else if(!/Turn on Forge AI/.test(d1)){bad++;console.log('FAIL languages: dialog lost its own heading')}
    else{ok++;console.log('PASS languages: the dialog says why, and still says what it turns on')}
    // control: the same gate with no reason must not carry the sentence
    await p.evaluate(()=>{const d=document.getElementById('aicdlg');if(d)d.remove();try{localStorage.removeItem('forge-aiconsent')}catch(e){}});
    const d2=await p.evaluate(()=>{aiGate();const d=document.getElementById('aicdlg');return d?d.innerText:''});
    if(!d2){bad++;console.log('FAIL control: aiGate() with no reason opened no dialog')}
    else if(WHY.test(d2)){bad++;console.log('FAIL control: the languages sentence leaks into every AI gate')}
    else{ok++;console.log('PASS control: a plain aiGate() has no languages sentence')}
    if(errs.length){bad++;console.log('FAIL page errors: '+errs.join(' | '))}
  }finally{await b.close();s.close()}
  fails.forEach(f=>console.log('FAIL source: '+f));
  console.log((bad||fails.length)?('FAILED '+bad+' browser, '+fails.length+' source'):('OK '+ok+' checks'));
  process.exit((bad||fails.length)?1:0);
})().catch(e=>{console.log('NOT RUN: '+e.message.split('\n')[0]);process.exit(3)});
