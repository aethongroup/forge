/* A reply must never claim more than the app contains: when the request asked for something the
   build could not do, the same reply names it. Floor: the corpus below must produce the named
   capabilities, or the gate fails rather than passing on an empty set. */
const p=require(process.env.PPT||'/tmp/forge/t/node_modules/puppeteer-core');
const CHROME=process.env.CHROME||'/usr/bin/google-chrome';
const CASES=[
 {msg:'a booking app with payments and reminders',must:['payments','reminders']},
 {msg:'a todo app with login and email',must:['accounts and sign-in','sending email']}
];
(async()=>{
 const b=await p.launch({executablePath:CHROME,args:['--no-sandbox'],headless:'new'});
 const pg=await b.newPage(); await pg.setViewport({width:390,height:844});
 await pg.evaluateOnNewDocument(()=>{try{localStorage.clear()}catch(e){}});
 await pg.goto('file://'+process.cwd()+'/public/index.html',{waitUntil:'domcontentloaded'});
 await new Promise(r=>setTimeout(r,4000));
 let fails=0,checked=0;
 for(const c of CASES){
   await pg.evaluate(m=>{const i=document.getElementById('cxin');i.value=m;document.getElementById('cxsend').click()},c.msg);
   await new Promise(r=>setTimeout(r,3500));
   const txt=await pg.evaluate(()=>{const m=document.querySelectorAll('#cxlog .cm');return m.length?m[m.length-1].textContent:''});
   checked++;
   if(txt.indexOf('Not in it')<0){console.log('FAIL no unmet line for: '+c.msg+' | reply: '+txt.slice(0,120));fails++}
   c.must.forEach(k=>{if(txt.indexOf(k)<0){console.log('FAIL reply does not name "'+k+'" for: '+c.msg);fails++}});
   // reset for the next case
   await pg.evaluate(()=>{try{localStorage.clear()}catch(e){}});
   await pg.reload({waitUntil:'domcontentloaded'}); await new Promise(r=>setTimeout(r,3500));
 }
 if(checked<CASES.length){console.log('FAIL only '+checked+' of '+CASES.length+' cases ran');fails++}
 await b.close();
 if(fails){console.log('check-unmet: '+fails+' failure(s)');process.exit(1)}
 console.log('check-unmet ok: '+checked+' cases, every reply named what it could not build');
})().catch(e=>{console.log('check-unmet crashed: '+e);process.exit(1)});
