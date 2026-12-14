/* The publish worker's routing, driven through its real fetch handler against a real database.
   A routing change is where a 200 hides: /menu answering 200 with the home page looked correct from
   every angle except the bytes. So every case here compares bytes, not statuses alone. */
import('node:sqlite').then(async sqlite=>{
const path=require('path');
let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
const db=new sqlite.DatabaseSync(':memory:');
const sql={exec(sql,...p){return db.prepare(sql).all(...p.map(v=>v===undefined?null:v)).map(r=>Object.assign({},r))}};
const mod=await import(path.join(process.cwd(),'publish','publish-worker.js'));
const store=new mod.Store({storage:{sql}},{RL_LIMIT:'0'});
const env={STORE:{idFromName:()=>'main',get:()=>({fetch:async(u,o)=>{const b=JSON.parse(o.body);const f=store[b.op];return Response.json(await f.call(store,b))}})},
           ALLOWED_ORIGINS:''};
const files=[
 {path:'index.html',text:"<h1>HOME PAGE</h1><nav><a href='menu.html'>Menu</a></nav>",b64:null},
 {path:'menu.html',text:"<h1>OUR MENU</h1><p>plate</p>",b64:null},
 {path:'style.css',text:'body{color:#111}',b64:null}];
const pub=await store.publish({ip:'t',name:'Two pages',files});
const base='https://w.example/s/'+pub.id;
const get=async u=>{const r=await mod.default.fetch(new Request(u),env);const t=await r.text();return {status:r.status,text:t,type:r.headers.get('content-type'),loc:r.headers.get('location')}};

const root=await get(base+'/');
ok(root.status===200&&root.text.includes('HOME PAGE'),'/ serves the home page ('+root.status+', '+root.text.length+' bytes)');
const direct=await get(base+'/menu.html');
ok(direct.status===200&&direct.text.includes('OUR MENU'),'/menu.html serves the menu page ('+direct.status+')');
const clean=await get(base+'/menu');
ok(clean.status===200,'/menu answers 200 ('+clean.status+')');
ok(clean.text===direct.text,'/menu serves the menu page\'s own bytes, not the home page');
ok(!clean.text.includes('HOME PAGE'),'/menu does not contain the home page');
const nope=await get(base+'/nothing-here');
ok(nope.status===404,'a path that exists in neither form is a real 404 ('+nope.status+')');
ok(!nope.text.includes('HOME PAGE'),'the 404 does not serve the home page');
const css=await get(base+'/style.css');
ok(css.status===200&&/text\/css/.test(css.type||''),'a stylesheet is served with its type ('+css.status+', '+(css.type||'')+')');
const noSlash=await get(base);
ok(noSlash.status===301&&(noSlash.loc||'').endsWith('/s/'+pub.id+'/'),'the store root without a slash redirects to the slashed form ('+noSlash.status+')');
/* /version is the only way to tell a deployment from HEAD apart from one built from it. It must answer
   the commit the deploy recorded, and it must say nothing rather than guess when nothing was recorded. */
const ver=await get('https://w.example/version');
ok(ver.status===200,'/version answers 200 ('+ver.status+')');
ok(/"commit":""/.test(ver.text),'/version says nothing when the deploy recorded no commit ('+ver.text.slice(0,80)+')');
const ver2=await (async()=>{const r=await mod.default.fetch(new Request('https://w.example/version'),Object.assign({},env,{BUILD_COMMIT:'abc1234',BUILD_TIME:'2026-12-14T00:00:00Z'}));return {status:r.status,text:await r.text()}})();
ok(/"commit":"abc1234"/.test(ver2.text),'/version answers the commit the deploy recorded ('+ver2.text.slice(0,90)+')');
const nested=await get(base+'/deep/page');
ok(nested.status===404,'a missing nested path is a 404, not the home page ('+nested.status+')');
console.log(fails?('WORKER ROUTING CHECK FAILED ('+fails+')'):'WORKER ROUTING CHECK PASSED');
process.exit(fails?1:0);
});
