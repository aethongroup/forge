/* Safe-area gate (web layer). The rule: nothing is drawn under the phone status bar, and nothing is
   clipped by the navigation or gesture bar. A browser cannot report real insets, but the app derives its
   padding from --sat/--sab/--sal/--sar, so this sets those to real phone values and measures the rendered
   boxes. Every assertion prints the numbers it used.
   This covers the web layer only: the Android wrapper's own insets belong to whoever builds the wrapper. */
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.join(__dirname,'..','public');
const T={'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,r)=>{const u=q.url.split('?')[0];if(u.startsWith('/api/')){r.statusCode=503;return r.end()}
  try{const f=path.join(ROOT,u==='/'?'index.html':u);r.setHeader('content-type',T[path.extname(f)]||'text/plain');r.end(fs.readFileSync(f))}catch(e){r.statusCode=404;r.end()}});
let fails=0;const ok=(c,m)=>{console.log((c?'PASS':'FAIL')+' '+m);if(!c)fails++};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const port=srv.address().port;
 const pup=require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core');
 const b=await pup.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--no-sandbox'],headless:'new'});
 const cases=[
  {name:'portrait, status 47 / gesture 34',w:390,h:844,sat:47,sab:34,sal:0,sar:0},
  {name:'portrait, notch sides 0 / nav bar 48',w:390,h:844,sat:24,sab:48,sal:0,sar:0},
  {name:'landscape, cutout sides 40',w:844,h:390,sat:24,sab:21,sal:40,sar:40}
 ];
 for(const c of cases){
  const pg=await b.newPage();await pg.setViewport({width:c.w,height:c.h});
  await pg.goto('http://localhost:'+port+'/',{waitUntil:'domcontentloaded'});
  await wait(600);
  const m=await pg.evaluate((c)=>{
   const root=document.documentElement;
   root.style.setProperty('--sat',c.sat+'px');root.style.setProperty('--sab',c.sab+'px');
   root.style.setProperty('--sal',c.sal+'px');root.style.setProperty('--sar',c.sar+'px');
   const box=e=>{const r=e.getBoundingClientRect();return {t:r.top,b:r.bottom,l:r.left,r:r.right,w:r.width,h:r.height}};
   const vis=e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0};
   const head=document.getElementById('cxtop')||document.querySelector('header');
   const send=document.getElementById('cxsend');
   const inp=document.getElementById('cxin');
   const headBtns=Array.from((head||document).querySelectorAll('button')).filter(vis).map(box);
   return {head:head?box(head):null,headBtns,send:send?box(send):null,inp:inp?box(inp):null,iw:innerWidth,ih:innerHeight};
  },c);
  const t=m.head?Math.min(...[m.head.t,...m.headBtns.map(x=>x.t)]):null;
  ok(t!==null&&t>=c.sat-1,c.name+': the header starts at or below the status inset (top '+t+' vs inset '+c.sat+')');
  ok(!!m.send&&m.send.b<=m.ih-c.sab+1,c.name+': the send button ends above the gesture inset (bottom '+(m.send?Math.round(m.send.b):'?')+' vs limit '+(m.ih-c.sab)+')');
  ok(!!m.inp&&m.inp.b<=m.ih-c.sab+1,c.name+': the text input is not clipped by the bottom inset (bottom '+(m.inp?Math.round(m.inp.b):'?')+' vs limit '+(m.ih-c.sab)+')');
  if(c.sal||c.sar){
   const bad=[m.send,m.inp].filter(Boolean).filter(x=>x.l<c.sal-1||x.r>m.iw-c.sar+1).length;
   ok(bad===0,c.name+': nothing runs into the side cutouts ('+bad+' control(s) outside '+c.sal+'/'+c.sar+')');
  }
  await pg.close();
 }
 await b.close();srv.close();
 console.log(fails?('SAFE AREA GATE FAILED: '+fails):'safe area gate passed');
 process.exit(fails?1:0);
})().catch(e=>{console.log('GATE ERROR '+e.message);srv.close();process.exit(1)});
