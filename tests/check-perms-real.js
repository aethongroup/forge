// Real web permission paths, fresh browser (no native bridge):
//  - Deny: camera Allow click fires the REAL getUserMedia, rejection -> blocked + Retry/Open settings, settings hint lands in chat
//  - Allow: CDP-granted camera -> getUserMedia resolves -> state ON
//  - Clipboard row shows Automatic, has no Allow button, and never touches clipboard contents
//  - Native-only rows show App only with no buttons on plain web
const puppeteer=require(process.env.PPT||'puppeteer-core'),http=require('http'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..','public');const mt={'.html':'text/html','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png'};
const srv=http.createServer((q,r)=>{let u=q.url.split('?')[0];if(u.startsWith('/api/')){r.statusCode=503;return r.end('{}')}try{r.setHeader('content-type',mt[path.extname(u==='/'?'index.html':u)]||'text/plain');r.end(fs.readFileSync(root+(u==='/'?'/index.html':u)))}catch(e){r.statusCode=404;r.end()}}).listen(0);
const sleep=t=>new Promise(r=>setTimeout(r,t));let bad=0;const ok=(c,m)=>{console.log(c?'PASS':'FAIL',m);if(!c)bad++};
(async()=>{const b=await puppeteer.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--no-sandbox','--use-fake-device-for-media-stream']});
const url='http://localhost:'+srv.address().port+'/';
async function page(grant){const c=await b.createBrowserContext();if(grant)await c.overridePermissions(url,grant);
 const pg=await c.newPage();await pg.setViewport({width:576,height:1000});const errs=[];pg.on('pageerror',e=>errs.push(String(e).slice(0,100)));
 await pg.evaluateOnNewDocument(()=>{try{localStorage.setItem('forge-ui',JSON.stringify({lang:'en',th:'dark'}))}catch(e){}
  window.__gum=0;window.__clip=0;const og=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=function(x){window.__gum++;return og(x)};
  if(navigator.clipboard){const ow=navigator.clipboard.writeText.bind(navigator.clipboard);navigator.clipboard.writeText=function(t){window.__clip++;return ow(t)}}});
 await pg.goto(url);await sleep(1200);await pg.evaluate(()=>document.querySelector('#cxset').click());await sleep(700);return{c,pg,errs}}
// --- Deny path (no grant: headless auto-denies the real prompt) ---
let P=await page(null);
let st=await P.pg.evaluate(()=>document.querySelector('.drow[data-k=camera]').dataset.s);ok(st==='off','deny-case camera starts off, got '+st);
await P.pg.evaluate(()=>document.querySelector('.drow[data-k=camera] button').click());await sleep(1200);
let gum=await P.pg.evaluate(()=>window.__gum);ok(gum===1,'deny-case real getUserMedia was called ('+gum+')');
st=await P.pg.evaluate(()=>document.querySelector('.drow[data-k=camera]').dataset.s);ok(st==='blocked','deny-case camera blocked after Deny, got '+st);
let btns=await P.pg.evaluate(()=>[...document.querySelectorAll('.drow[data-k=camera] button')].map(b=>b.textContent));
ok(btns.length===2&&/Retry/.test(btns[0])&&/Open settings/.test(btns[1]),'deny-case Retry + Open settings offered: '+btns.join(','));
await P.pg.evaluate(()=>[...document.querySelectorAll('.drow[data-k=camera] button')].find(b=>/Open settings/.test(b.textContent)).click());await sleep(600);
let said=await P.pg.evaluate(()=>{const c=document.querySelector('#cxlog');return c?c.textContent:''});ok(/settings/i.test(said),'deny-case Open settings posts guidance in chat');
ok(P.errs.length===0,'deny-case no JS errors '+P.errs.join('|'));
// clipboard: automatic, no button, no clipboard write
let clip=await P.pg.evaluate(()=>{const r=document.querySelector('.drow[data-k=clipboard]');return{s:r.dataset.s,btns:r.querySelectorAll('button').length}});
ok(clip.s==='auto'&&clip.btns===0,'clipboard Automatic with no Allow button: '+JSON.stringify(clip));
ok(await P.pg.evaluate(()=>window.__clip===0),'clipboard contents never touched');
// native-only rows honest on plain web
let nat=await P.pg.evaluate(()=>[...document.querySelectorAll('.drow')].filter(r=>['overlay','usage','home','allfiles','contacts','notifaccess','battery'].includes(r.dataset.k)).map(r=>r.dataset.k+':'+r.dataset.s+':b'+r.querySelectorAll('button').length));
// The card no longer carries native-only rows at all. State the number so an empty set cannot pass
// this check by being empty.
ok(nat.length===0,'no native-only rows in the card (found '+nat.length+': '+nat.join(' ')+')');
const allRows=await P.pg.evaluate(()=>document.querySelectorAll('.drow').length);
ok(allRows===6,'the card lists exactly the six implemented capabilities (found '+allRows+')');
await P.c.close();
// --- Allow path (grant after load = user pressed Allow on the real prompt) ---
P=await page(null);
await P.c.overridePermissions(url,['camera','microphone']);
await P.pg.evaluate(()=>document.querySelector('.drow[data-k=camera] button').click());await sleep(1200);
gum=await P.pg.evaluate(()=>window.__gum);st=await P.pg.evaluate(()=>document.querySelector('.drow[data-k=camera]').dataset.s);
ok(gum===1&&st==='on','allow-case real getUserMedia called and state ON (gum='+gum+', s='+st+')');
ok(P.errs.length===0,'allow-case no JS errors '+P.errs.join('|'));await P.c.close();
await b.close();srv.close();console.log(bad?bad+' FAILED':'REAL-PERMS CHECKS PASSED');process.exit(bad?1:0)})();
