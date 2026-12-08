/* Placeholder parity: every translated string must carry the same {tokens} as its English source.
   A translated screen that drops a {name} renders a blank where a value should be. */
const fs=require('fs'),path=require('path');
const dirs=['public/i18n','public/i18n/apps'];
const tok=s=>{const m=String(s).match(/\{[a-zA-Z0-9_]+\}/g)||[];return m.map(x=>x.toLowerCase()).sort().join(',')};
let files=0,checked=0,bad=[];
for(const d of dirs){
  if(!fs.existsSync(d))continue;
  for(const f of fs.readdirSync(d).filter(x=>x.endsWith('.json'))){
    files++;
    let o; try{o=JSON.parse(fs.readFileSync(path.join(d,f),'utf8'))}catch(e){bad.push(f+': unreadable JSON');continue}
    for(const k in o){ if(k.charAt(0)==='_'||typeof o[k]!=='string')continue; checked++;
      if(tok(k)!==tok(o[k])) bad.push(f+' :: '+k.slice(0,40)+' :: '+tok(k)+' vs '+tok(o[k])); }
  }
}
const FLOOR=150;
console.log('files '+files+', strings '+checked);
let fails=0;
if(files<90){console.log('FAIL fewer than 90 dictionary files ('+files+')');fails++}
if(checked<FLOOR){console.log('FAIL fewer than '+FLOOR+' strings checked ('+checked+')');fails++}
if(bad.length){console.log('FAIL placeholder mismatches: '+bad.length);bad.slice(0,8).forEach(x=>console.log('  '+x));fails++}
console.log(fails?'PLACEHOLDER CHECK FAILED':'PLACEHOLDER CHECK PASSED');
process.exit(fails?1:0);
