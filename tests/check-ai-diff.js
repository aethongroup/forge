/* AI diff gate: the reply in the chat is built from the project files, never from the model's prose.
   Two phases, both against a stub /api/code:
     nochange: the model returns nothing -> the chat must say nothing changed, and the files must not move.
     change:   the model returns a changed index.html -> the chat must name the new field from the diff,
               and the preview must re-render with that field.
   A gate that inspected an empty set would pass for the wrong reason, so every assertion names a number. */
const http=require('http'),fs=require('fs'),path=require('path');
const p=require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core');
const ROOT=path.join(__dirname,'..','public');
/* An ephemeral port: a leftover instance from a killed run sharing 8098 closed the other instance's
   server mid-read and surfaced as a detached Frame, which looked like a product defect. */
let PORT=0;
const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.txt':'text/plain; charset=utf-8','.png':'image/png','.ico':'image/x-icon'};
/* Each phase runs in its own process: five browsers in one process exhausted this box and the last
   phase's frame detached mid-read, which would have blocked ships for a reason that is not a defect. */
if(!process.env.PHASES){
  const {spawnSync}=require('child_process');
  const phases=['nochange','change','remove','quota','fail'];
  let bad=0;
  for(const ph of phases){
    const r=spawnSync(process.execPath,[__filename],{env:Object.assign({},process.env,{PHASES:ph}),stdio:'inherit'});
    if(r.status!==0)bad++;
  }
  console.log(bad?('AI DIFF GATE FAILED: '+bad+' phase(s)'):'AI diff gate passed');
  process.exit(bad?1:0);
}
let mode='nochange';
const srv=http.createServer((req,res)=>{
  const u=decodeURIComponent(req.url.split('?')[0]);
  if(u==='/api/ai-status'){const b=JSON.stringify({ok:true,backends:3});res.writeHead(200,{'content-type':'application/json','content-length':Buffer.byteLength(b)});return res.end(b)}
  if(u==='/__mode'){mode=u && (req.url.split('m=')[1]||mode);res.writeHead(200);return res.end('ok')}
  /* The edit path for a project that already exists posts to /api/forge (the first build uses /api/code),
     and both answer with the same {files:[{path,content}]} shape, so one stub serves both. */
  if(u==='/api/code'||u==='/api/forge'){
    let raw='';req.on('data',c=>raw+=c);req.on('end',()=>{
      if(mode==='quota'||mode==='fail'){
        const b=JSON.stringify({error:mode==='quota'?'quota':'fail'});
        res.writeHead(mode==='quota'?429:502,{'content-type':'application/json','content-length':Buffer.byteLength(b)});return res.end(b)}
      let body={};try{body=JSON.parse(raw||'{}')}catch(e){}
      if(process.env.DUMP)console.log('DUMP paths sent: '+JSON.stringify((body.files||[]).map(f=>f.path))+' keys: '+Object.keys(body).join(','));
      let files=[];
      const sent=(body.files||[]).map(f=>String(f.path||''));
      if(!sent.length){
        /* A new project: one page, with a form field, which is what a real build returns and what the
           edit turn below then edits. Without this the project was created out of a made-up app.js and
           every later assertion measured a project shape the product never produces. */
        files=[{path:'index.html',content:'<!doctype html><html><body><h1>Barber shop</h1><form><label>Name<input name="who"></label><button>Book</button></form></body></html>'}];
      }
      if(mode==='remove'){
        (body.files||[]).forEach(f=>{const c=String(f.content||'');
          if(f.path==='index.html'){
            let out=c.replace(/<input[^>]*>/, '');
            if(out===c)out=c.replace(/>([^<]{4,60})</,'><');
            if(out!==c)files.push({path:'index.html',content:out})}});
        if(!files.length)files=[{path:'app.js',content:'/* touched */'}];
      }
      /* No "unapplied" mode on purpose: with the apply step as it stands every file the AI returns lands
         in site.raw, including a new path, so the lost-edit case is not reachable from here. The message
         for a genuine no-op now names the files the AI sent (see the afterS===beforeS branch in the page). */
      if(mode==='change'){
        (body.files||[]).forEach(f=>{const c=String(f.content||'');
          if(f.path==='index.html'&&c.indexOf('</body>')>=0)files.push({path:'index.html',content:c.replace('</body>','<label>Payment note<input name="pnote" placeholder="Payment note"></label>\n</body>')})});
        if(!files.length)files=[{path:'app.js',content:'/* touched */'}];
      }
      const b=JSON.stringify({files});res.writeHead(200,{'content-type':'application/json','content-length':Buffer.byteLength(b)});res.end(b)});
    return;
  }
  let f=path.join(ROOT,u==='/'?'index.html':u);
  if(!f.startsWith(ROOT)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);return res.end('no')}
  const b=fs.readFileSync(f);res.writeHead(200,{'content-type':TYPES[path.extname(f)]||'application/octet-stream','content-length':b.length});res.end(b);
});
let fails=0;const ok=(c,m)=>{console.log((c?'PASS':'FAIL')+' '+m);if(!c)fails++};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 PORT=srv.address().port;
 const PHASES=(process.env.PHASES||'nochange,change,remove,quota,fail').split(',');
 for(const phase of PHASES){
  try{
  mode=phase;
  /* One browser per phase: five pages in one browser ran the renderer out of memory on this box and the frame detached mid-read. */
  const b=await p.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage'],headless:'new'});
  const pg=await b.newPage();
  /* the service worker claims the client and replaces the execution context mid-test; these gates do not test the worker */
  try { await pg.setBypassServiceWorker(true); } catch (e) {}await pg.setViewport({width:390,height:844});
  /* The app replaces the preview iframe while a read is in flight, which can destroy the execution
     context mid-call. Retry those reads instead of failing the gate for a timing accident. */
  const _ev=pg.evaluate.bind(pg),_wf=pg.waitForFunction.bind(pg);
  pg.evaluate=async(f,...a)=>{let e;for(let i=0;i<5;i++){try{return await _ev(f,...a)}catch(err){e=err;await new Promise(r=>setTimeout(r,400))}}throw e};
  pg.waitForFunction=async(f,...a)=>{let e;for(let i=0;i<3;i++){try{return await _wf(f,...a)}catch(err){e=err;await new Promise(r=>setTimeout(r,400))}}throw e};
  const errs=[];pg.on('pageerror',e=>errs.push(e.message));
  pg.on('dialog',d=>d.accept());
  await pg.evaluateOnNewDocument(()=>{try{localStorage.clear()}catch(e){}});
  for(let a=0;a<3;a++){try{await pg.goto('http://localhost:'+PORT+'/',{waitUntil:'domcontentloaded'});break}catch(e){await wait(500)}}
  await pg.waitForFunction(()=>!!document.getElementById('cxin'),{timeout:20000});
  await pg.waitForFunction(()=>window.aiOK===true,{timeout:15000}).catch(()=>{});
  /* Consent is its own gate. This gate is about the reply being built from the files, so grant it here with
     the same key the consent dialog writes and switch AI on; without it the local no-AI path answers and
     every assertion below tests the wrong branch. */
  await pg.evaluate(()=>{try{localStorage.setItem('forge-aiconsent','1')}catch(e){}try{AIC=true;F.ai=true}catch(e){}});
  const aiOK=await pg.evaluate(()=>!!window.aiOK);
  ok(aiOK,phase+': the AI backend answers and Forge sees it');
  await pg.evaluate(()=>{const i=document.getElementById('cxin');i.value='a booking app for my barber shop';document.getElementById('cxsend').click()});
  await wait(3000);
  const built=await pg.evaluate(()=>!!(window.site&&site.kind==='app'));
  ok(built,phase+': the app was built before the AI turn');
  await pg.evaluate(()=>{const i=document.getElementById('cxin');i.value='add a payment note field';document.getElementById('cxsend').click()});
  await wait(4000);
  const read=async(fn)=>{let e;for(let i=0;i<4;i++){try{return await pg.evaluate(fn)}catch(err){e=err;await wait(400)}}throw e};
  const r=await read(()=>{
   const log=(document.getElementById('cxlog')||{}).innerText||'';
   const lines=log.split('\n').filter(Boolean);
   let pvHits=0;try{pvHits=(document.getElementById('pv').contentDocument.body.innerHTML.match(/Payment note/g)||[]).length}catch(e){pvHits=-1}
   let files=[];try{files=siteFiles(site).map(f=>({path:f.path,c:String(f.content||'')}))}catch(e){files=[]}
   return {last:lines[lines.length-1]||'',dots:lines.filter(x=>x.trim()==='…'||/^…$/.test(x.trim())).length,over:Object.keys((window.site&&site.over)||{}),pvHits,files,
    fieldInProject:files.some(f=>/Payment note/.test(f.c)),fieldPaths:files.filter(f=>/Payment note/.test(f.c)).map(f=>f.path),projectPaths:files.map(f=>f.path)};
  });
  if(phase==='nochange'){
   ok(/Nothing changed/i.test(r.last),'nochange: the chat says nothing changed ('+r.last.slice(0,70)+')');
   ok(!/^Done|is now built|I built|I made/i.test(r.last),'nochange: the chat does not claim any work');
   ok(r.over.length===0,'nochange: no file was written into the project (files touched: '+r.over.length+')');
   ok(r.pvHits===0,'nochange: the preview still has no Payment note (hits: '+r.pvHits+')');
  }else if(phase==='quota'||phase==='fail'){
   /* Two honest sentences say the same thing here: the current edit path says "The AI did not answer",
      an older path says "I could not reach Forge AI". The assertion is that the chat reports the AI
      failure instead of claiming work, so accept either and keep the three assertions around it. */
   const want=phase==='quota'?/free (AI )?quota is used up/i:/(could not reach Forge AI|did not answer)/i;
   ok(want.test(r.last),phase+': the chat says what actually happened ('+r.last.slice(0,80)+')');
   ok(!/Nothing changed/i.test(r.last),phase+': the chat does not blame the instruction');
   ok(r.over.length===0,phase+': no file was written (files touched: '+r.over.length+')');
  }else if(phase==='remove'){
   ok(!r.fieldInProject,'remove: the field is gone from the project file (still in: '+(r.fieldPaths.join(',')||'none')+')');
   ok(!/same files/i.test(r.last),'remove: the chat does not claim the AI returned the same files ('+r.last.slice(0,70)+')');
   ok(r.projectPaths.length>0,'remove: the project still has its files ('+r.projectPaths.join(',')+')');
  }else{
   /* The assertion is the file, not the sentence: an edit turn that reports success and leaves the project
      untouched is the failure this phase exists to catch. */
   ok(r.fieldInProject,'change: the field the AI returned is in the project file ('+(r.fieldPaths.join(',')||'nowhere')+' of '+r.projectPaths.join(',')+')');
   ok(!/same files/i.test(r.last),'change: the chat does not claim the AI returned the same files ('+r.last.slice(0,70)+')');
   ok(r.pvHits>0,'change: the preview re-rendered with the new field (hits: '+r.pvHits+')');
  }
  ok(r.dots===0,'the waiting placeholder was replaced, not left behind (left: '+r.dots+')');
  ok(errs.length===0,'no JS errors on the page ('+errs.slice(0,2).join(' | ')+')');
  try{await b.close()}catch(e){}
  }catch(err){ok(false,phase+': the phase threw before its checks ran ('+String(err&&err.message||err).slice(0,80)+')')}
 }
 srv.close();
 console.log(fails?('AI DIFF GATE FAILED: '+fails):'AI diff gate passed');
 process.exit(fails?1:0);
})().catch(e=>{console.log('GATE ERROR '+e.message);srv.close();process.exit(1)});
