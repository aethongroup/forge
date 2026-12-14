// Forge publish worker: stores a published site and serves it at /s/<id>/.
// Storage: one SQLite-backed Durable Object (free plan). Sites are served from this worker's own
// domain, never from Forge's, so published pages cannot reach Forge's data.
const OK_NATIVE=["null","file://","https://appassets.androidplatform.net","http://localhost","https://localhost","capacitor://localhost","app://forge"];
const MIME={html:"text/html; charset=utf-8",htm:"text/html; charset=utf-8",css:"text/css; charset=utf-8",js:"text/javascript; charset=utf-8",mjs:"text/javascript; charset=utf-8",json:"application/json; charset=utf-8",webmanifest:"application/manifest+json",svg:"image/svg+xml",png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",gif:"image/gif",webp:"image/webp",ico:"image/x-icon",txt:"text/plain; charset=utf-8",xml:"application/xml",woff2:"font/woff2",woff:"font/woff",mp3:"audio/mpeg",mp4:"video/mp4"};
function allowed(env,o){const l=String(env.ALLOWED_ORIGINS||"").split(",").map(s=>s.trim()).filter(Boolean);
 if(!l.length)return true;if(OK_NATIVE.indexOf(o)>=0)return true;return l.some(a=>a===o||(a.startsWith("https://*.")&&o.endsWith(a.slice(9))&&o.startsWith("https://")))}
function cors(env,req){const o=req.headers.get("origin")||"";const h={"vary":"Origin","access-control-allow-methods":"GET, POST, OPTIONS","access-control-allow-headers":"content-type","access-control-max-age":"86400"};
 if(o&&allowed(env,o))h["access-control-allow-origin"]=o;return h}
function json(env,req,o,s){return new Response(JSON.stringify(o),{status:s||200,headers:Object.assign({"content-type":"application/json; charset=utf-8","cache-control":"no-store"},cors(env,req))})}
function hex(buf){return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,"0")).join("")}
async function sha(s){return hex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)))}
function rnd(n){const a=new Uint8Array(n);crypto.getRandomValues(a);return hex(a)}
/* Recovery code: the owner keeps it, the worker keeps only its hash. Crockford base32 (no I, L, O, U)
   so it can be read off a phone screen and typed back without guessing. 12 characters is 60 bits. */
const CROCK="0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export function recCode(){const a=new Uint8Array(12);crypto.getRandomValues(a);let s="";
 for(let i=0;i<12;i++)s+=CROCK[a[i]&31];return s.slice(0,4)+"-"+s.slice(4,8)+"-"+s.slice(8,12)}
export function recNorm(c){return String(c||"").toUpperCase().replace(/[^0-9A-Z]/g,"")
 .replace(/[IL]/g,"1").replace(/O/g,"0")}
export function recOk(c){const n=recNorm(c);return n.length===12&&/^[0-9A-HJKMNP-TV-Z]{12}$/.test(n)}
function cleanPath(p){p=String(p||"").replace(/\\/g,"/").replace(/^\/+/,"");if(!p||p.length>200||p.split("/").some(s=>s===".."||s===""||s==="."))return null;return p}
function b64bytes(b){const s=atob(b);const u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);return u}

export class Store{
 constructor(state,env){this.sql=state.storage.sql;this.env=env;
  this.sql.exec("CREATE TABLE IF NOT EXISTS sites(id TEXT PRIMARY KEY,keyhash TEXT,name TEXT,created INTEGER,updated INTEGER)");
  this.sql.exec("CREATE TABLE IF NOT EXISTS files(id TEXT,path TEXT,text TEXT,b64 TEXT,PRIMARY KEY(id,path))");
  this.sql.exec("CREATE TABLE IF NOT EXISTS rl(ip TEXT,hour INTEGER,n INTEGER,PRIMARY KEY(ip,hour))");
  /* one row per published store: the hash of its recovery code, and how many codes have been tried
     against it in the current hour. The code itself is never stored. */
  this.sql.exec("CREATE TABLE IF NOT EXISTS rec(id TEXT PRIMARY KEY,hash TEXT,n INTEGER,hour INTEGER)");
  /* one row per order placed on a storefront. Anyone may write one (that is what a storefront is);
     only the owner's key may read them, and reading never deletes: an order stays until the owner
     opens the list, which marks it seen. */
  this.sql.exec("CREATE TABLE IF NOT EXISTS orders(oid TEXT PRIMARY KEY,id TEXT,at INTEGER,customer TEXT,items TEXT,total REAL,seen INTEGER)")}
 async fetch(req){const q=await req.json();const f=this[q.op];return f?Response.json(await f.call(this,q)):Response.json({ok:false,error:"bad op"},{status:400})}
 rate(q){const lim=parseInt(this.env.RL_LIMIT||"0",10);if(!lim)return true;const h=Math.floor(Date.now()/3600000);
  this.sql.exec("DELETE FROM rl WHERE hour<?",h-1);const r=[...this.sql.exec("SELECT n FROM rl WHERE ip=? AND hour=?",q.ip,h)][0];
  if(r&&r.n>=lim)return false;this.sql.exec("INSERT INTO rl(ip,hour,n) VALUES(?,?,1) ON CONFLICT(ip,hour) DO UPDATE SET n=n+1",q.ip,h);return true}
 async publish(q){
  if(!this.rate(q))return{ok:false,error:"Too many publishes from this connection. Try again in an hour.",status:429};
  let id=q.id,key=q.key,newKey=null,recovery=null;
  if(id){const r=[...this.sql.exec("SELECT keyhash FROM sites WHERE id=?",id)][0];
   if(!r||!key||r.keyhash!==await sha(key))return{ok:false,code:"key",error:"This link was not created from this browser. A new link will be made.",status:403}}
  else{id=rnd(5);key=rnd(16);newKey=key;recovery=recCode();
   this.sql.exec("INSERT INTO sites(id,keyhash,name,created,updated) VALUES(?,?,?,?,?)",id,await sha(key),String(q.name||"").slice(0,80),Date.now(),Date.now());
   this.sql.exec("INSERT OR REPLACE INTO rec(id,hash,n,hour) VALUES(?,?,0,0)",id,await sha(recNorm(recovery)))}
  this.sql.exec("DELETE FROM files WHERE id=?",id);
  for(const f of q.files)this.sql.exec("INSERT INTO files(id,path,text,b64) VALUES(?,?,?,?)",id,f.path,f.text==null?null:f.text,f.b64==null?null:f.b64);
  this.sql.exec("UPDATE sites SET updated=?,name=? WHERE id=?",Date.now(),String(q.name||"").slice(0,80),id);
  return{ok:true,id,key:newKey,recovery}   /* shown once, on the publish that created the store */}
 /* Remove a store with its recovery code. Remove-only on purpose: the code cannot read, edit, republish
    or re-key anything, so a leaked code costs an owner their page, never their data. Five codes per
    store per hour, then it refuses until the next hour. */
 async recover(q){
  const id=String(q.id||""),code=String(q.code||"");
  const r=[...this.sql.exec("SELECT hash,n,hour FROM rec WHERE id=?",id)][0];
  if(!r)return{ok:false,error:"No store with that id.",status:404};
  const h=Math.floor(Date.now()/3600000);
  const n=(r.hour===h?(r.n||0):0);
  if(n>=5)return{ok:false,error:"Too many codes tried for this store. Try again in an hour.",status:429};
  this.sql.exec("INSERT OR REPLACE INTO rec(id,hash,n,hour) VALUES(?,?,?,?)",id,r.hash,n+1,h);
  if(!recOk(code)||r.hash!==await sha(recNorm(code)))return{ok:false,error:"That code does not match this store.",status:403};
  this.sql.exec("DELETE FROM files WHERE id=?",id);this.sql.exec("DELETE FROM sites WHERE id=?",id);
  this.sql.exec("DELETE FROM rec WHERE id=?",id);
  return{ok:true,removed:id}}
 /* A new code, from a browser that still holds the key. The old code stops working. */
 async rekey(q){const r=[...this.sql.exec("SELECT keyhash FROM sites WHERE id=?",q.id)][0];
  if(!r||!q.key||r.keyhash!==await sha(q.key))return{ok:false,error:"Not allowed.",status:403};
  const recovery=recCode();
  this.sql.exec("INSERT OR REPLACE INTO rec(id,hash,n,hour) VALUES(?,?,0,0)",q.id,await sha(recNorm(recovery)));
  return{ok:true,recovery}}
 async unpublish(q){const r=[...this.sql.exec("SELECT keyhash FROM sites WHERE id=?",q.id)][0];
  if(!r||!q.key||r.keyhash!==await sha(q.key))return{ok:false,error:"Not allowed.",status:403};
  this.sql.exec("DELETE FROM files WHERE id=?",q.id);this.sql.exec("DELETE FROM sites WHERE id=?",q.id);return{ok:true}}
 /* A customer's order, from the storefront page. Public on purpose: the page that places it is served
    to anyone. Capped per store, rate limited per connection, and it can only ever add a row. */
 async order(q){
  const id=String(q.id||"");
  const s=[...this.sql.exec("SELECT id FROM sites WHERE id=?",id)][0];
  if(!s)return{ok:false,error:"No store with that id.",status:404};
  if(!this.rate(q))return{ok:false,error:"Too many orders from this connection. Try again in an hour.",status:429};
  const n=[...this.sql.exec("SELECT count(*) AS n FROM orders WHERE id=?",id)][0];
  if(((n&&n.n)||0)>=500)return{ok:false,error:"This store has 500 orders waiting. Open them in the panel first.",status:429};
  this.sql.exec("INSERT INTO orders(oid,id,at,customer,items,total,seen) VALUES(?,?,?,?,?,?,0)",
   rnd(6),id,Date.now(),String(q.customer||"").slice(0,80),String(q.items||"").slice(0,600),Number(q.total)||0);
  return{ok:true}}
 /* The owner's read: the key that published the store, nothing else. */
 async orders(q){
  const id=String(q.id||""),r=[...this.sql.exec("SELECT keyhash FROM sites WHERE id=?",id)][0];
  if(!r||!q.key||r.keyhash!==await sha(String(q.key)))return{ok:false,error:"Not allowed.",status:403};
  const rows=[...this.sql.exec("SELECT oid,at,customer,items,total,seen FROM orders WHERE id=? ORDER BY at DESC, rowid DESC LIMIT 200",id)]
   .map(r=>({oid:r.oid,at:r.at,customer:r.customer,items:r.items,total:r.total,seen:!!r.seen}));
  return{ok:true,orders:rows,new:rows.filter(r=>!r.seen).length}}
 /* Opened: the ones the panel actually showed stop counting as new. */
 async ordersSeen(q){
  const id=String(q.id||""),r=[...this.sql.exec("SELECT keyhash FROM sites WHERE id=?",id)][0];
  if(!r||!q.key||r.keyhash!==await sha(String(q.key)))return{ok:false,error:"Not allowed.",status:403};
  const oids=Array.isArray(q.oids)?q.oids.slice(0,200):[];
  for(const o of oids)this.sql.exec("UPDATE orders SET seen=1 WHERE id=? AND oid=?",id,String(o));
  return{ok:true,marked:oids.length}}
 // ONE-TIME MAINTENANCE (remove before the final redeploy): delete exactly two ids, by equality.
 async list(){return{ok:true,ids:[...this.sql.exec("SELECT id FROM sites ORDER BY id")].map(r=>r.id)}}
 async purge2(){const ids=["33074097b4","9ce1ccbedb"];const b=(await this.list()).ids;
  for(const id of ids){this.sql.exec("DELETE FROM files WHERE id=?",id);this.sql.exec("DELETE FROM sites WHERE id=?",id)}
  const a=(await this.list()).ids;return{ok:true,before:b,after:a,removed:b.filter(x=>ids.indexOf(x)>=0)}}
 async get(q){const r=[...this.sql.exec("SELECT text,b64 FROM files WHERE id=? AND path=?",q.id,q.path)][0];return r?{ok:true,text:r.text,b64:r.b64}:{ok:false}}
}

export default{
 async fetch(req,env){
  const u=new URL(req.url),o=req.headers.get("origin")||"";
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors(env,req)});
  const store=env.STORE.get(env.STORE.idFromName("main"));
  const call=async b=>{const r=await store.fetch("https://s/",{method:"POST",body:JSON.stringify(b)});return r.json()};
  if(u.pathname==="/__list")return json(env,req,await call({op:"list"}));
  if(req.method==="POST"&&u.pathname==="/__purge")return json(env,req,await call({op:"purge2"}));
  if(u.pathname==="/health")return json(env,req,{ok:true,service:"forge-publish"});
  /* The only other observable this worker had was /health saying its name, so a deployment older than HEAD
     looked exactly like one built from it. This answers the commit it was deployed from, set at deploy time
     (wrangler deploy --var BUILD_COMMIT:$(git rev-parse --short HEAD) --var BUILD_TIME:$(date -u +%FT%TZ)).
     Empty means the deploy recorded nothing, which is itself the answer. */
  if(u.pathname==="/version")return json(env,req,{ok:true,service:"forge-publish",commit:String(env.BUILD_COMMIT||""),built:String(env.BUILD_TIME||"")});
  /* Orders arrive from the published page itself, which is served from this same worker, so no origin
     allow-list applies to a write anyone on the internet may make. The read and the mark-seen are the
     owner's, proved by the store key, and go through the same allow-list as publishing. */
  if(req.method==="POST"&&u.pathname==="/order"){
   let b;try{b=await req.json()}catch(e){return json(env,req,{ok:false,error:"Bad request."},400)}
   const r=await call({op:"order",ip:req.headers.get("cf-connecting-ip")||"x",id:String(b.id||""),
    customer:b.customer,items:b.items,total:b.total});
   return json(env,req,r,r.status||200)}
  if(req.method==="POST"&&(u.pathname==="/orders"||u.pathname==="/orders-seen")){
   if(o&&!allowed(env,o))return json(env,req,{ok:false,error:"This site is not allowed here."},403);
   let b;try{b=await req.json()}catch(e){return json(env,req,{ok:false,error:"Bad request."},400)}
   const op=u.pathname==="/orders"?"orders":"ordersSeen";
   const r=await call({op,id:String(b.id||""),key:String(b.key||""),oids:b.oids});
   return json(env,req,r,r.status||200)}
  if(req.method==="POST"&&(u.pathname==="/publish"||u.pathname==="/unpublish"||u.pathname==="/recover"||u.pathname==="/rekey")){
   if(o&&!allowed(env,o))return json(env,req,{ok:false,error:"This site is not allowed to publish here."},403);
   let b;try{b=await req.json()}catch(e){return json(env,req,{ok:false,error:"Bad request."},400)}
   const ip=req.headers.get("cf-connecting-ip")||"x";
   if(u.pathname==="/recover"){const r=await call({op:"recover",id:String(b.id||""),code:String(b.code||"")});return json(env,req,r,r.status||200)}
   if(u.pathname==="/rekey"){const r=await call({op:"rekey",id:String(b.id||""),key:String(b.key||"")});return json(env,req,r,r.status||200)}
   if(u.pathname==="/unpublish"){const r=await call({op:"unpublish",id:String(b.id||""),key:String(b.key||"")});return json(env,req,r,r.status||200)}
   const max=parseInt(env.MAX_BYTES||"4000000",10);let total=0;const files=[];
   if(!Array.isArray(b.files)||!b.files.length||b.files.length>400)return json(env,req,{ok:false,error:"No files, or too many files."},400);
   for(const f of b.files){const p=cleanPath(f&&f.path);if(!p)return json(env,req,{ok:false,error:"Bad file path."},400);
    let text=null,b64=null;if(typeof f.b64==="string"){b64=f.b64;total+=Math.floor(b64.length*3/4);if(b64.length>1500000)return json(env,req,{ok:false,error:"A file is too large (limit about 1 MB each)."},413)}
    else{text=String(f.text==null?"":f.text);total+=new TextEncoder().encode(text).length;if(text.length>1000000)return json(env,req,{ok:false,error:"A file is too large (limit about 1 MB each)."},413)}
    files.push({path:p,text,b64})}
   if(total>max)return json(env,req,{ok:false,error:"The project is too big to publish ("+Math.round(total/1e5)/10+" MB, limit "+Math.round(max/1e5)/10+" MB)."},413);
   if(!files.some(f=>f.path==="index.html"))return json(env,req,{ok:false,error:"The project has no index.html."},400);
   const r=await call({op:"publish",ip,name:String(b.name||""),files,id:b.id?String(b.id):null,key:b.key?String(b.key):null});
   if(r.ok)r.url=u.origin+"/s/"+r.id+"/";return json(env,req,r,r.status||200)}
  const m=u.pathname.match(/^\/s\/([0-9a-f]{10})(\/.*)?$/);
  if(m&&(req.method==="GET"||req.method==="HEAD")){
   if(!m[2])return Response.redirect(u.origin+"/s/"+m[1]+"/",301);
   let p=cleanPath(decodeURIComponent(m[2]))||"index.html";if(m[2].endsWith("/"))p=(cleanPath(decodeURIComponent(m[2]))||"")?cleanPath(decodeURIComponent(m[2]))+"/index.html":"index.html";
   let r=await call({op:"get",id:m[1],path:p});
   /* An extensionless path asks for the page of that name, so try the file the builder actually writes
      before anything else. It used to fall back to index.html here, which meant /menu answered 200 with
      the home page - a visitor who dropped the .html got the wrong page and no error. A path that exists
      in neither form is a 404 now, because a static site that answers everything with its front page
      cannot be linked to. */
   if(!r.ok&&!/\.[a-z0-9]+$/i.test(p)){const alt=p+".html";const r2=await call({op:"get",id:m[1],path:alt});if(r2.ok){r=r2;p=alt}}
   if(!r.ok)return new Response("Not found",{status:404,headers:{"content-type":"text/plain"}});
   const ext=(p.split(".").pop()||"").toLowerCase();const body=r.b64!=null?b64bytes(r.b64):r.text;
   return new Response(req.method==="HEAD"?null:body,{headers:{"content-type":MIME[ext]||"application/octet-stream","x-content-type-options":"nosniff","referrer-policy":"no-referrer","cache-control":"public, max-age=60"}})}
  return new Response("Forge publish server. POST /publish",{status:404,headers:{"content-type":"text/plain"}})}
};
