/* The counter-only refusal, tested against real git repos and a host we control rather than reasoned about.
   The guard asks the host, not git: the tree carries an id, the live sw.js carries an id, and the two are
   the same only when the content is the same. A host it cannot reach is 78, never a pass.
   Exit codes: 0 = already live (refuse), 1 = something to ship, 78 = cannot tell.
   The host here is a local server on an ephemeral port, so this test never reads production and cannot pass
   because the live site happened to be reachable. */
const cp=require('child_process'),fs=require('fs'),path=require('path'),os=require('os'),http=require('http');
const GUARD=path.join(__dirname,'..','scripts','counter-only.sh');
let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
const sh=(cmd,cwd)=>cp.execSync(cmd,{cwd,stdio:['ignore','pipe','pipe']}).toString();
/* async, not execFileSync: this test serves the host from this same process, and a synchronous child blocks
   the event loop so the server cannot answer and every row reads as "cannot tell". */
const runAsync=(script,cwd,env)=>new Promise((res)=>cp.execFile('bash',[script,cwd],{env:Object.assign({},process.env,env||{})},(e)=>res(e?e.code:0)));
const run=(cwd,env)=>runAsync(GUARD,cwd,env);
const serve=(id)=>new Promise((res)=>{const s=http.createServer((q,r)=>{r.writeHead(200,{'content-type':'application/javascript'});r.end('const C="'+id+'";')});s.listen(0,'127.0.0.1',()=>res({s,url:'http://127.0.0.1:'+s.address().port+'/sw.js'}))});
const mk=(id)=>{const d=fs.mkdtempSync(path.join(os.tmpdir(),'ctr-'));
  fs.mkdirSync(path.join(d,'public'));fs.mkdirSync(path.join(d,'functions'));
  fs.writeFileSync(path.join(d,'public','sw.js'),'const C="'+id+'";');
  fs.writeFileSync(path.join(d,'public','index.html'),'<meta name="build" content="'+id+'">');
  fs.writeFileSync(path.join(d,'public','version.json'),'{"build":"'+id+'"}');
  fs.writeFileSync(path.join(d,'public','style.css'),'body{}');
  fs.writeFileSync(path.join(d,'functions','a.js'),'x');
  sh('git init -q . && git add -A && git -c user.name=t -c user.email=t@t commit -q -m "real change"',d);
  return d};
(async()=>{
const host=await serve('forge-v6cec560');
const env={LIVE_SW:host.url,NO_PROXY:'127.0.0.1,localhost',no_proxy:'127.0.0.1,localhost'};
const d=mk('forge-v2c0a37a');
ok(await run(d,env)===1,'a tree whose id the host does not serve is something to ship');
fs.writeFileSync(path.join(d,'public','style.css'),'\nnew{}');
ok(await run(d,env)===1,'a dirty shipped tree is something to ship even when the ids differ');
sh('git checkout -q public/style.css',d);
/* the tree now carries what the host serves */
fs.writeFileSync(path.join(d,'public','sw.js'),'const C="forge-v6cec560";');
fs.writeFileSync(path.join(d,'public','index.html'),'<meta name="build" content="forge-v6cec560">');
fs.writeFileSync(path.join(d,'public','version.json'),'{"build":"forge-v6cec560"}');
sh('git add -A && git -c user.name=t -c user.email=t@t commit -q -m "build: deployed"',d);
ok(await run(d,env)===0,'a clean tree carrying the id the host serves is refused: it is already live');
fs.writeFileSync(path.join(d,'public','style.css'),'\nnew{}');
ok(await run(d,env)===1,'a real change on top of an already-live id is something to ship');
sh('git checkout -q public/style.css',d);
fs.writeFileSync(path.join(d,'public','version.json'),'{"build":"forge-v6cec560","note":1}');
ok(await run(d,env)===0,'only an id file dirty is still refused');
sh('git checkout -q public/version.json',d);
fs.writeFileSync(path.join(d,'public','newpage.html'),'<h1>new</h1>');
ok(await run(d,env)===1,'an untracked new page is something to ship');
host.s.close();
ok(await run(d,env)===78,'a host that does not answer says cannot tell rather than passing');
const nod=fs.mkdtempSync(path.join(os.tmpdir(),'ctr-nogit-'));
const host2=await serve('forge-v6cec560');
ok(await run(nod,{LIVE_SW:host2.url,NO_PROXY:'127.0.0.1,localhost',no_proxy:'127.0.0.1,localhost'})===78,'a directory with no sw.js says cannot tell rather than guessing');
host2.s.close();
/* can this check fail? a guard whose comparison is removed has to go red on the first row */
const mut=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'ctr-mut-')),'counter-only.sh');
fs.writeFileSync(mut,fs.readFileSync(GUARD,'utf8').replace('if [ "$TREE_ID" != "$LIVE_ID" ]; then','if false; then'));
const runMut=(cwd,env)=>runAsync(mut,cwd,env);
const host3=await serve('forge-v6cec560');
const d2=mk('forge-v2c0a37a');
ok(await runMut(d2,{LIVE_SW:host3.url,NO_PROXY:'127.0.0.1,localhost',no_proxy:'127.0.0.1,localhost'})===0,'the mutated guard (comparison removed) goes green where the real one says ship - so this test can fail');
host3.s.close();
for(const x of [d,d2,nod]) fs.rmSync(x,{recursive:true,force:true});
console.log(fails?('COUNTER-ONLY CHECK FAILED ('+fails+')'):'COUNTER-ONLY CHECK PASSED');
process.exit(fails?1:0);
})();
