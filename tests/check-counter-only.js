/* The counter-only refusal, tested against real git repos rather than reasoned about.
   If the guard is wrong in the safe direction it blocks every ship; wrong in the other direction it lets
   a number-only version out. Both are cheap to check here and expensive to discover on a deploy. */
const cp=require('child_process'),fs=require('fs'),path=require('path'),os=require('os');
const GUARD=path.join(__dirname,'..','scripts','counter-only.sh');
let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
const sh=(cmd,cwd)=>cp.execSync(cmd,{cwd,stdio:['ignore','pipe','pipe']}).toString();
const run=cwd=>{try{cp.execFileSync('bash',[GUARD,cwd],{stdio:'ignore'});return 0}catch(e){return e.status}};
const mk=()=>{const d=fs.mkdtempSync(path.join(os.tmpdir(),'ctr-'));
  fs.mkdirSync(path.join(d,'public'));fs.mkdirSync(path.join(d,'functions'));
  fs.writeFileSync(path.join(d,'public','sw.js'),'const C="forge-v1";');
  fs.writeFileSync(path.join(d,'public','index.html'),'<meta name="build" content="forge-v1">');
  fs.writeFileSync(path.join(d,'public','version.json'),'{"build":"forge-v1"}');
  fs.writeFileSync(path.join(d,'public','style.css'),'body{}');
  fs.writeFileSync(path.join(d,'functions','a.js'),'x');
  sh('git init -q . && git add -A && git -c user.name=t -c user.email=t@t commit -q -m "real change"',d);
  return d};
const d=mk();
ok(run(d)===1,'a normal commit with real changes may ship');
sh('git -c user.name=t -c user.email=t@t commit -q --allow-empty -m "build: forge-v2 deployed"',d);
ok(run(d)===0,'a deploy commit with a clean tree is refused: only the counter would change');
fs.appendFileSync(path.join(d,'public','style.css'),'\nnew{}');
ok(run(d)===1,'a deploy commit with a real file changed may ship');
sh('git checkout -q public/style.css',d);
fs.writeFileSync(path.join(d,'public','sw.js'),'const C="forge-v2";');
fs.writeFileSync(path.join(d,'public','index.html'),'<meta name="build" content="forge-v2">');
fs.writeFileSync(path.join(d,'public','version.json'),'{"build":"forge-v2"}');
ok(run(d)===0,'only the three id files dirty is still refused');
fs.writeFileSync(path.join(d,'public','newpage.html'),'<h1>new</h1>');
ok(run(d)===1,'an untracked new page may ship');
const nod=()=>fs.mkdtempSync(path.join(os.tmpdir(),'ctr-nogit-'));
ok(run(nod())===78,'a directory that is not a repo says cannot tell rather than guessing');
fs.rmSync(d,{recursive:true,force:true});
console.log(fails?('COUNTER-ONLY CHECK FAILED ('+fails+')'):'COUNTER-ONLY CHECK PASSED');
process.exit(fails?1:0);
