/* Opening mark gate: the mark cannot go missing, and it cannot go stale.
   Three faults, each a number, each a fail:
     1. THUMB is not an inline data URI (a fetch could race the first frame).
     2. the layer's background is not assigned in the statement that creates it (the PRISM fault:
        assigned inside an onload callback leaves an overlay with no mark).
     3. public/forge-mark.png no longer hashes to tools/open-mark.hash (the mark was changed and the
        embed was not regenerated). */
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const ROOT=path.join(__dirname,'..');
const js=fs.readFileSync(path.join(ROOT,'public','forge-open.js'),'utf8');
let fails=0;const ok=(c,m)=>{console.log((c?'PASS':'FAIL')+' '+m);if(!c)fails++};
const m=js.match(/var THUMB = '(data:image\/[a-z]+;base64,[A-Za-z0-9+/=]{200,})'/);
ok(!!m,'THUMB is an inline data URI ('+(m?m[1].length+' base64 chars':'not found')+')');
const creation=js.split('\n').filter(l=>/background:url\(' \+ THUMB/.test(l));
ok(creation.length===1,'the mark background is assigned in the layer\'s creation statement ('+creation.length+' site)');
const fetches=/full\.src\s*=\s*mark/.test(js)||/backgroundImage\s*=\s*'url\(' \+ mark/.test(js)||/new Image\(\)[\s\S]{0,200}?src\s*=/.test(js);
ok(!fetches,'the overlay never fetches a mark file (no image load, no background swap from a path)');
const src=fs.readFileSync(path.join(ROOT,'public','forge-mark.png'));
const h=crypto.createHash('sha256').update(src).digest('hex');
const stored=fs.readFileSync(path.join(ROOT,'tools','open-mark.hash'),'utf8').trim();
ok(h===stored,'the mark file still matches the hash the embed was generated from ('+h.slice(0,12)+' vs '+stored.slice(0,12)+')');
/* 4. No call site may hand the overlay a mark path. PRISM's embedded mark was correct and never used,
      because index.html passed a filename to play() and play() prefers it: the overlay fetched and
      decoded the file on every launch. The embedded mark has to be the only thing the first frame can
      draw, so any mark passed from a call site must itself be an inline data URI. */
const htmlFiles=fs.readdirSync(path.join(ROOT,'public')).filter(f=>/\.html$/.test(f));
let dataMark=0,pathMark=0,callSites=0;
htmlFiles.forEach(f=>{
  const h=fs.readFileSync(path.join(ROOT,'public',f),'utf8');
  dataMark+=(h.match(/data-mark=/g)||[]).length;
  const re=/(?:FORGEOpen\.)?play\(\s*\{([^}]*)\}?/g;let m;
  while((m=re.exec(h))){const body=m[1]||'';const mm=body.match(/mark\s*:\s*(['"])(.*?)\1/);if(mm){callSites++;if(!/^data:image\//.test(mm[2]))pathMark++}}
});
ok(dataMark===0,'no element passes data-mark ('+dataMark+' found, '+htmlFiles.length+' html files scanned)');
ok(pathMark===0,'no play() call passes a mark path ('+callSites+' call site(s) with a mark, '+pathMark+' a path)');
/* 5. The page's own policy must allow data: images. A CSP with default-src 'self' and no img-src
      makes the embedded mark unreachable, and then something else draws the mark and the first frame
      waits on that something else. No policy at all passes; a policy that forbids data: fails. */
const policyFiles=[path.join(ROOT,'public','_headers'),path.join(ROOT,'functions','api','_middleware.js')].filter(f=>fs.existsSync(f));
let policies=0,cspOk=true;
policyFiles.forEach(f=>{
  const t=fs.readFileSync(f,'utf8');
  const re=/content-security-policy["':= ]{1,4}([^"'\n]+)/gi;let m;
  while((m=re.exec(t))){
    policies++;
    const csp=m[1];
    const img=/img-src([^;]*)/i.exec(csp);
    if(img){if(!/data:/i.test(img[1]))cspOk=false}
    else{const d=/default-src([^;]*)/i.exec(csp);if(d&&!/data:/i.test(d[1]))cspOk=false}
  }
});
ok(cspOk,'no policy forbids data: images ('+policies+' content-security-policy declaration(s) found)');

/* 6. Measured, not read: the overlay starts from the tag alone, and the mark it paints is the embedded
      data URI. A request for the mark file during the first second fails the gate. */
const http=require('http');const T={'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,r)=>{const u=q.url.split('?')[0];if(u.startsWith('/api/')){r.statusCode=503;return r.end()}
  try{const f=path.join(ROOT,'public',u==='/'?'index.html':u);r.setHeader('content-type',T[path.extname(f)]||'text/plain');r.end(fs.readFileSync(f))}catch(e){r.statusCode=404;r.end()}});
(async()=>{
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const port=srv.address().port;
 const pup=require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core');
 const b=await pup.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--no-sandbox'],headless:'new'});
 const pg=await b.newPage();await pg.setViewport({width:390,height:844});
 const markReqs=[];pg.on('request',r=>{if(/forge-mark\.png/.test(r.url()))markReqs.push(r.url())});
 await pg.goto('http://localhost:'+port+'/',{waitUntil:'domcontentloaded'});
 /* poll for the first frame where the cover is up: a single sample 200 ms in loses the race on a loaded machine
    and reads as "no overlay" when the overlay simply had not faded in yet. It still fails if opacity never rises. */
 const read=()=>pg.evaluate(()=>{const r=document.getElementById('forgeopen');if(!r)return {up:false};
   const layers=Array.from(r.querySelectorAll('div'));let bg='';
   for(const l of layers){const v=getComputedStyle(l).backgroundImage;if(v&&/^url\(/.test(v)){bg=v;break}}
   return {up:true,opacity:parseFloat(getComputedStyle(r).opacity)||0,bg:bg.slice(0,40)}});
 let st={up:false};
 for(let i=0;i<25;i++){st=await read();if(st.up&&st.opacity>0)break;await new Promise(r=>setTimeout(r,100))}
 ok(st.up&&st.opacity>0,'the overlay starts from the script tag alone, with no attribute ('+(st.up?'opacity '+st.opacity:'no overlay')+')');
 ok(/^url\("?data:image/.test(st.bg),'the first frame paints the embedded data URI ('+(st.bg||'no background')+')');
 ok(markReqs.length===0,'the overlay never requests the mark file ('+markReqs.length+' request(s))');
 await b.close();srv.close();
 console.log(fails?('OPEN MARK GATE FAILED: '+fails):'opening mark gate passed');
 process.exit(fails?1:0);
})().catch(e=>{console.log('GATE ERROR '+e.message);srv.close();process.exit(1)});
