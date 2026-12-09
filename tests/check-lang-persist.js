// A language the reader picks has to survive a reload. It did not: the picker wrote forge-tl and the preboot
// read the UI state's lang first, decided English, and cleared it - so the page quietly came back in English
// with no message, which reads as the app never having a picker at all. This gate picks languages through the
// real select, reloads, and fails if the page is English again.
const puppeteer=require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core'),http=require('http'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..','public');
const mt={'.html':'text/html','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,r)=>{let u=q.url.split('?')[0];if(u.startsWith('/api/')){r.statusCode=503;return r.end('{}')}
 try{r.setHeader('content-type',mt[path.extname(u==='/'?'index.html':u)]||'text/plain');r.end(fs.readFileSync(root+(u==='/'?'/index.html':u)))}catch(e){r.statusCode=404;r.end()}}).listen(0);
const sleep=t=>new Promise(r=>setTimeout(r,t));
let bad=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)bad++};
const LANGS=[['de','de'],['ja','ja'],['ar','ar']];
(async()=>{
 const b=await puppeteer.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--no-sandbox']});
 const pg=await b.newPage();await pg.setViewport({width:390,height:844});
 const st=()=>pg.evaluate(()=>({tl:(()=>{try{return localStorage.getItem('forge-tl')||''}catch(e){return ''}})(),
   lang:document.documentElement.lang,text:(document.body.innerText||'').slice(0,120)}));
 await pg.goto('http://localhost:'+srv.address().port+'/',{waitUntil:'load'});await sleep(900);
 const base=(await st()).text;
 for(const [code,expect] of LANGS){
  await pg.select('#lsel',code);await sleep(2200);
  const picked=await st();
  ok(picked.lang===expect,'picked '+code+' and the page is in it ('+picked.lang+')');
  await pg.reload({waitUntil:'load'});await sleep(2200);
  const after=await st();
  ok(after.lang===expect,'after a reload '+code+' is still the language ('+after.lang+')');
  ok(after.text!==base,'after a reload the page is not back to the English text');
  ok(after.tl===code||code==='ar','the stored translation still says '+code+' ('+(after.tl||'empty')+')');
  await pg.evaluate(()=>{try{localStorage.clear()}catch(e){}});
  await pg.reload({waitUntil:'load'});await sleep(900);
 }
 await b.close();srv.close();
 console.log(bad?('LANG PERSIST: '+bad+' FAILED'):'LANG PERSIST PASSED');process.exit(bad?1:0)
})().catch(e=>{console.error(e);process.exit(1)});
