// Gate: every class selector in the shipped CSS must match at least one element in at least one built state.
// Two shipped bugs were silent no-ops of this shape: a data-style variant nothing set, and a class name no
// element carried. A visual sweep can miss both; this turns them into a red build.
// Known-conditional classes live in tests/orphan-allow.txt, one per line, "name  reason". A stale entry fails too.
const puppeteer=require(process.env.PPT||'puppeteer-core'),http=require('http'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..','public');
const mt={'.html':'text/html','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json','.css':'text/css'};
const srv=http.createServer((q,r)=>{let u=q.url.split('?')[0];if(u.startsWith('/api/')){r.statusCode=503;return r.end('{}')}let f=root+(u==='/'?'/index.html':u);try{r.setHeader('content-type',mt[path.extname(f)]||'text/plain');r.end(fs.readFileSync(f))}catch(e){r.statusCode=404;r.end()}}).listen(0);
const sleep=t=>new Promise(r=>setTimeout(r,t));
const allowPath=path.join(__dirname,'orphan-allow.txt');
const allow=new Set();
if(fs.existsSync(allowPath))fs.readFileSync(allowPath,'utf8').split('\n').forEach(l=>{const t=l.trim();if(t&&!t.startsWith('#'))allow.add(t.split(/\s+/)[0])});
(async()=>{const port=srv.address().port;
const b=await puppeteer.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
const seen=new Set();const declaredAll=[];const declaredAttrs=[];const seenAttrs=new Set();
const snap=pg=>pg.evaluate(()=>{const out=[];
 /* The built app, the course preview and the store dashboard all render inside same-origin iframes now,
    so a walk of the top document alone never sees their roots: that is how data-style=a/b/c and the
    course day states read as orphans. Descend into every readable frame, bounded so a self-nesting
    frame cannot loop. */
 function walk(doc,depth){if(!doc||depth>3)return;
  doc.querySelectorAll('*').forEach(e=>{if(e.classList)for(const c of e.classList)out.push(c);
   for(const a of e.attributes){if(a.name.startsWith('data-')||['dir','lang','role','type','disabled','hidden','open','aria-expanded','aria-pressed','aria-selected','aria-hidden'].includes(a.name))out.push('@'+a.name+'='+a.value)}});
  doc.querySelectorAll('iframe,frame').forEach(f=>{try{const d=f.contentDocument;if(d&&d.documentElement&&d!==doc)walk(d,depth+1)}catch(e){}});}
 walk(document,0);
  // pseudo-state classes the app toggles by hand are still real; collect them from attributes too
  return out});
const cssClasses=async pg=>pg.evaluate(()=>{
  const cls=new Set(),attrs=new Set();
  const walk=rules=>{for(const r of rules){if(r.selectorText){
      for(const m of r.selectorText.matchAll(/\.(-?[_a-zA-Z][_a-zA-Z0-9-]*)/g))cls.add(m[1]);
      // attribute selectors: [name], [name=value], [name^=value], [name*=value] ...
      for(const m of r.selectorText.matchAll(/\[\s*([-\w]+)\s*(?:([~^|$*]?=)\s*"?([^\]"\s]*)"?)?\s*\]/g))attrs.add(m[1]+(m[2]?m[2]+m[3]:''));
    }
    else if(r.cssRules)walk(r.cssRules)}};
  for(const ss of document.styleSheets){try{walk(ss.cssRules)}catch(e){}}
  return {cls:[...cls],attrs:[...attrs]}});
const states=[['ar','light']];
for(const [lang,th] of states){
  const c=await b.createBrowserContext();const pg=await c.newPage();await pg.setViewport({width:360,height:760});
try{await pg.setBypassServiceWorker(true)}catch(e){}  /* the worker claims the client and kills the execution context mid-run */
  await pg.evaluateOnNewDocument((th,lang)=>{try{localStorage.setItem('forge-ui',JSON.stringify({lang,th}));localStorage.setItem('forge:intro-seen','1')}catch(e){}},th,lang);
  await pg.goto(`http://localhost:${port}/`);await sleep(1000);
  (await snap(pg)).forEach(x=>seen.add(x));
  await pg.evaluate(()=>{const t=document.querySelector('#cxin');t.value='a todo app';t.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))});
  await sleep(1200);(await snap(pg)).forEach(x=>seen.add(x));          // streaming
  await sleep(6500);(await snap(pg)).forEach(x=>seen.add(x));          // built
  // explicit overlay pass: the states the user actually reaches, opened by id so a renamed label cannot skip them
  for(const [id,waitMs] of [['tbfi',1400],['tbpv',1400],['cxset',900]]){
    const did=await pg.evaluate((id)=>{const e=document.getElementById(id);if(!e)return false;e.click();return true},id);
    if(did){await sleep(waitMs);(await snap(pg)).forEach(x=>seen.add(x));
      // scroll any overflowing chip row to its end so the scroll-state classes are exercised too
      await pg.evaluate(()=>{document.querySelectorAll('.ov .sub,#cxtools').forEach(s=>{s.scrollLeft=document.documentElement.dir==='rtl'?-99999:99999})});
      await sleep(400);(await snap(pg)).forEach(x=>seen.add(x));
      await pg.keyboard.press('Escape');await sleep(300);}
  }
  const ids=await pg.evaluate(()=>[...document.querySelectorAll('button[id],a[id],div[id]')].filter(e=>{const r=e.getBoundingClientRect();if(!(r.width>0&&r.height>0))return false;
  /* a click sweep must not follow a link or submit a form: the document changes and the frame handle dies with it */
  if(e.tagName==='A'){var h=e.getAttribute('href');if(h&&h.charAt(0)!=='#')return false}
  if(e.getAttribute('target'))return false;
  if(e.tagName==='BUTTON'&&(e.getAttribute('type')||'').toLowerCase()==='submit')return false;
  return (e.tagName!=='DIV'||e.onclick||e.getAttribute('role')==='button')}).map(e=>e.id).filter(x=>/^(cx|tb|ov|pub|lg|si)/.test(x)&&!['tbfi','tbpv','cxset'].includes(x)));
  for(const id of ids){
    const clicked=await pg.evaluate((id)=>{const e=document.getElementById(id);if(!e)return false;e.click();return true},id);
    if(!clicked)continue;
    await sleep(900);(await snap(pg)).forEach(x=>seen.add(x));
    await pg.keyboard.press('Escape');await sleep(300);
    await pg.evaluate(()=>{for(const s of['#ovfix','#ovpvx','#ovlgx','#ovstx'])try{document.querySelector(s)?.click()}catch(e){}});await sleep(250);
    (await snap(pg)).forEach(x=>seen.add(x));
  }
  const cc=await cssClasses(pg);declaredAll.push(...cc.cls);declaredAttrs.push(...cc.attrs);
  await c.close();
}
const declared=[...new Set(declaredAll)];
const seenPlain=new Set([...seen].filter(x=>!x.startsWith('CSS:')));
const orphans=declared.filter(c=>!seenPlain.has(c)).sort();
const seenAttr=new Set([...seen].filter(x=>x.startsWith('@')).map(x=>x.slice(1)));
const matchAttr=(decl)=>{const m=decl.match(/^([-\w]+)([~^|$*]?=)(.*)$/);
  if(!m)return seenAttr.has(decl+'=')||[...seenAttr].some(x=>x.startsWith(decl+'='));
  const [,name,op,val]=m;
  for(const pair of seenAttr){const i=pair.indexOf('=');if(pair.slice(0,i)!==name)continue;const v=pair.slice(i+1);
    if(op==='='&&v===val)return true; if(op==='^='&&v.startsWith(val))return true; if(op==='$='&&v.endsWith(val))return true;
    if(op==='*='&&v.includes(val))return true; if(op==='~='&&v.split(/\s+/).includes(val))return true; if(op==='|='&&(v===val||v.startsWith(val+'-')))return true}
  return false};
const attrOrphans=[...new Set(declaredAttrs)].filter(a=>!matchAttr(a)).sort();
const isAttr=a=>a.includes('=')||a.startsWith('data-')||a.startsWith('aria-');
const stale=[...allow].filter(a=>!isAttr(a)&&!orphans.includes(a));
const unexplained=orphans.filter(o=>!allow.has(o));
console.log(`declared classes: ${declared.length} | seen in a built state: ${declared.length-orphans.length} | declared attribute selectors: ${[...new Set(declaredAttrs)].length} | orphans: ${attrOrphans.length}`);
if(attrOrphans.length)console.log('attribute orphans:',attrOrphans.join(' '));
if(orphans.length)console.log('orphans:',orphans.join(' '));
if(stale.length)console.log('allowlist entries that no longer orphan (remove them):',stale.join(' '));
await b.close();srv.close();
const attrUnexplained=attrOrphans.filter(a=>!allow.has(a));const attrStale=[...allow].filter(a=>isAttr(a)&&!attrOrphans.includes(a));
if(attrStale.length)console.log('allowlist attribute entries that no longer orphan:',attrStale.join(' '));
if(unexplained.length)console.log('unexplained classes:',unexplained.join(' '));
if(attrUnexplained.length)console.log('unexplained attributes:',attrUnexplained.join(' '));
if(unexplained.length||stale.length||attrUnexplained.length||attrStale.length){console.log(`ORPHAN CHECK FAILED (${unexplained.length} unexplained, ${stale.length} stale, ${attrUnexplained.length} attribute orphans)`);process.exit(1)}
console.log('ORPHAN CHECK PASSED');process.exit(0)})();
