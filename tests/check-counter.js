/* The build counter has to agree with its own history, not only with live.
   A deploy writes the counter into the tree. If that write is never committed, git says one number and
   the live site serves another, and the counter stops meaning "which build is serving" - which is the one
   thing it is for. On 9 Dec that happened twice in an hour: git said v149, live served v150.
   This gate reads the committed value and compares it with the working tree, and it checks the three
   files that carry the id agree with each other. */
const fs=require('fs'),path=require('path'),cp=require('child_process');
const ROOT=path.join(__dirname,'..');
let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const swId=(read('public/sw.js').match(/forge-v[0-9a-z]+/)||[])[0]||'';
const metaId=(read('public/index.html').match(/<meta name="build" content="(forge-v[0-9a-z]+)">/)||[])[1]||'';
let verId='';try{verId=JSON.parse(read('public/version.json')).build||''}catch(e){}
ok(/^forge-v[0-9a-z]+$/.test(swId),'public/sw.js carries a build id ('+swId+')');
ok(metaId===swId,'the build meta matches the cache name ('+metaId+' vs '+swId+')');
ok(verId===swId,'version.json matches the cache name ('+verId+' vs '+swId+')');
let headId=null;
try{
  headId=(cp.execSync('git show HEAD:public/sw.js',{cwd:ROOT,encoding:'utf8',stdio:['ignore','pipe','ignore']})
    .match(/forge-v[0-9a-z]+/)||[])[0]||null;
}catch(e){headId=null}
if(headId===null){
  console.log('NOT RUN: no committed copy of public/sw.js to compare against (not a git checkout, or the file is new)');
  console.log(fails?('COUNTER CHECK FAILED ('+fails+')'):'COUNTER CHECK PASSED');
  process.exit(fails?1:0);
}
ok(headId===swId,'the counter in the tree is the counter git has (tree '+swId+', HEAD '+headId+')');
if(headId!==swId){
  console.log('     a deploy wrote a build id the tree never committed. Commit public/sw.js, public/index.html');
  console.log('     and public/version.json together, with a message saying the deploy wrote it.');
}
console.log(fails?('COUNTER CHECK FAILED ('+fails+')'):'COUNTER CHECK PASSED');
process.exit(fails?1:0);
