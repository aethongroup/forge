/* The counter-only refusal, tested against real trees and a host we control rather than reasoned about.
   The guard hashes the tree the way the ship does and compares that with the id the host serves, so the
   two are the same only when the content is the same content. Reading the id out of sw.js instead was a
   defect: that literal is the LAST deploy's id, so after any content change the guard refused the ship as
   "already live" and the only way past it was to bypass it.
   Exit codes: 0 = already live (refuse), 1 = something to ship, 78 = cannot tell.
   The host is a local server on an ephemeral port, so this test never reads production. */
const cp=require('child_process'),fs=require('fs'),path=require('path'),os=require('os'),http=require('http');
const GUARD=path.join(__dirname,'..','scripts','counter-only.sh');
const TOOL=path.join(__dirname,'..','scripts','build-id.sh');
let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
const sh=(cmd,cwd)=>cp.execSync(cmd,{cwd,stdio:['ignore','pipe','pipe']}).toString();
/* the id the ship would derive for a tree - the same tool the guard runs, not a copy of it. It used to be
   hash-lib's tree_hash, which is the gate stamp's hash and not the build id: the guard moved to the pinned
   fleet tool and this copy kept measuring the old derivation, so it went red on trees that agree. */
const derive=(dir)=>'forge-'+cp.execFileSync('bash',[TOOL,dir]).toString().split('\n').filter(l=>l.startsWith('build '))[0].split(' ')[1];
const runAsync=(script,cwd,env)=>new Promise((res)=>cp.execFile('bash',[script,cwd],{env:Object.assign({},process.env,env||{})},(e)=>res(e?e.code:0)));
const run=(cwd,env)=>runAsync(GUARD,cwd,env);
const serve=(id)=>new Promise((res)=>{const s=http.createServer((q,r)=>{r.writeHead(200,{'content-type':'application/javascript'});r.end('const C="'+id+'";')});s.listen(0,'127.0.0.1',()=>res({s,url:'http://127.0.0.1:'+s.address().port+'/sw.js'}))});
const NP={NO_PROXY:'127.0.0.1,localhost',no_proxy:'127.0.0.1,localhost'};
const mk=(css)=>{const d=fs.mkdtempSync(path.join(os.tmpdir(),'ctr-'));
  fs.mkdirSync(path.join(d,'public'));fs.mkdirSync(path.join(d,'functions'));
  fs.writeFileSync(path.join(d,'public','sw.js'),'const C="forge-v0000000";');
  fs.writeFileSync(path.join(d,'public','index.html'),'<meta name="build" content="forge-v0000000">');
  fs.writeFileSync(path.join(d,'public','version.json'),'{"build":"forge-v0000000"}');
  fs.writeFileSync(path.join(d,'public','style.css'),css||'body{}');
  fs.writeFileSync(path.join(d,'functions','a.js'),'x');
  fs.writeFileSync(path.join(d,'wrangler.toml'),'name = "x"');
  sh('git init -q . && git add -A && git -c user.name=t -c user.email=t@t commit -q -m "real change"',d);
  return d};
(async()=>{
const live=mk();const liveId=derive(live);
const host=await serve(liveId);const env=Object.assign({LIVE_SW:host.url},NP);
ok(await run(live,env)===0,'a clean tree whose own bytes the host serves is refused: it is already live');
const other=mk('body{color:red}');
ok(derive(other)!==liveId,'two trees that differ in one file derive different ids (the id is keyed on the bytes)');
ok(await run(other,env)===1,'a tree whose bytes differ from what the host serves is something to ship');
fs.writeFileSync(path.join(live,'public','style.css'),'\nnew{}');
ok(await run(live,env)===1,'uncommitted work under the shipped tree is something to ship');
sh('git checkout -q public/style.css',live);
/* version.json is the stamp, not content: the fleet tool leaves it aside on purpose, because the stamp
   writes the id into it and an id that hashed itself would depend on itself. So a hand edit to it does not
   move the id and the guard calls the tree already live - and that is the right answer, because nothing
   that is only the stamp can be shipped as a change. This row states that boundary out loud instead of
   asserting a change the derivation deliberately does not see. */
const before=derive(live);
fs.writeFileSync(path.join(live,'public','version.json'),'{"build":"forge-v0000000","note":1}');
ok(derive(live)===before,'a hand-edited version.json does not move the id: version.json is the stamp, not content');
ok(await run(live,env)===0,'so a tree whose only change is the stamp is still already live');
sh('git checkout -q public/version.json',live);
ok(await run(live,env)===0,'back to the tree the host serves, refused again');
host.s.close();
ok(await run(live,env)===78,'a host that does not answer says cannot tell rather than passing');
const empty=fs.mkdtempSync(path.join(os.tmpdir(),'ctr-empty-'));
ok(await run(empty,Object.assign({LIVE_SW:'http://127.0.0.1:1/sw.js'},NP))===78,'a directory with no tree says cannot tell rather than guessing');
/* can this check fail? a guard whose comparison is removed has to go red on a live tree */
const mutDir=fs.mkdtempSync(path.join(os.tmpdir(),'ctr-mut-'));
fs.copyFileSync(TOOL,path.join(mutDir,'build-id.sh')); /* the guard derives with this, so the mutant needs it too */
const mut=path.join(mutDir,'counter-only.sh');
fs.writeFileSync(mut,fs.readFileSync(GUARD,'utf8').replace('if [ "$TREE_ID" != "$LIVE_ID" ]; then','if false; then'));
const host2=await serve('forge-vdeadbee');
ok(await runAsync(mut,other,Object.assign({LIVE_SW:host2.url},NP))===0,'the mutated guard (comparison removed) goes green where the real one says ship - so this test can fail');
host2.s.close();
for(const x of [live,other,empty]) fs.rmSync(x,{recursive:true,force:true});
console.log(fails?('COUNTER-ONLY CHECK FAILED ('+fails+')'):'COUNTER-ONLY CHECK PASSED');
process.exit(fails?1:0);
})();
