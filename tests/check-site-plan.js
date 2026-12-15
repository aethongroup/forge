#!/usr/bin/env node
/* Does the site's substance section come from the person's words and the type, or is it the same grid?
 *
 * The defect: a restaurant that said "we serve grilled fish and rice" and a bakery that said "we sell
 * sourdough, croissants and baguettes" produced the same page under the same heading "What you get", with
 * generic filler beside each item. The words were used in the hero and the about text and nowhere else.
 *
 * The fix under test: factsOf() reads what the description says is sold or served, headFor() names the
 * section from the type (a menu is not a features grid), and the items are the person's own, with no
 * invented line beside them. A description that names nothing must keep the old generic items, and
 * stripInvented() must still drop what needs facts nobody gave.
 *
 * Exit codes: 0 as specified, 1 a case wrong, 3 could not measure.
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
const CASES=[
 {k:'EN restaurant naming dishes',d:'A restaurant website called Nile, we serve grilled fish and rice',
  want:{title:'Menu',items:['grilled fish','rice']}},
 {k:'EN bakery naming breads',d:'A bakery called Bread and Butter, we sell sourdough, croissants and baguettes',
  want:{title:'Menu',items:['sourdough','croissants','baguettes']}},
 {k:'AR shop naming goods',d:'متجر اسمه النور، بنبيع عطور وشمع',
  want:{title:'اللي بنبيعه',items:['عطور','شمع']}},
 // control: names nothing it sells, so no item may be claimed from the description
 {k:'control: clinic naming no service',d:'A dental clinic called Smile Care',want:{title:'Services',notItems:['A dental clinic called Smile Care']}}
];
(async()=>{
 const {s,port}=await serve();const base='http://127.0.0.1:'+port+'/';
 const b=await puppeteer.launch({executablePath:CHROME,headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
 let bad=0;
 try{
  for(const c of CASES){
   const cx=await b.createBrowserContext();const p=await cx.newPage();await p.setViewport({width:390,height:844});
   const errs=[];p.on('pageerror',e=>errs.push(String(e).slice(0,90)));
   await p.goto(base,{waitUntil:'load'});await new Promise(r=>setTimeout(r,1200));
   await p.click('#cxin');await p.type('#cxin',c.d);await p.keyboard.press('Enter');await new Promise(r=>setTimeout(r,2500));
   const st=await p.evaluate(()=>{const w=window.site;if(!w)return null;const f=w.pages[0].secs.filter(x=>x.type==='features')[0];
     return {type:w.type,title:f&&f.d.title,items:f&&(f.d.items||[]).map(i=>i[0]),kinds:w.pages[0].secs.map(x=>x.type)}});
   const msgs=[];
   if(!st)msgs.push('no site was built');
   else{
     if(c.want.title&&st.title!==c.want.title)msgs.push('heading is '+JSON.stringify(st.title)+', wanted '+JSON.stringify(c.want.title));
     if(c.want.items&&JSON.stringify(st.items)!==JSON.stringify(c.want.items))msgs.push('items are '+JSON.stringify(st.items)+', wanted '+JSON.stringify(c.want.items));
     if(c.want.notItems)for(const x of c.want.notItems)if((st.items||[]).indexOf(x)>=0)msgs.push('claimed '+JSON.stringify(x)+' as an item from a description that names no item');
     if(st.kinds.indexOf('testimonials')>=0||st.kinds.indexOf('stats')>=0)msgs.push('invented a section nobody gave facts for');
     if(errs.length)msgs.push('page errors: '+errs.join(' | '));
   }
   if(msgs.length){bad++;console.log('FAIL '+c.k)}else console.log('PASS '+c.k+(st?' ('+st.type+': '+st.title+')':''))
   if(msgs.length)msgs.forEach(m=>console.log('     '+m));
   await cx.close();
  }
 }finally{await b.close();s.close()}
 console.log(bad?('FAILED '+bad+' of '+CASES.length):('OK '+CASES.length+' cases'));
 process.exit(bad?1:0);
})().catch(e=>{console.log('NOT RUN: '+e.message.split('\n')[0]);process.exit(3)});
