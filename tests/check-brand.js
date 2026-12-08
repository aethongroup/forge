// Gate: a translation may never drop a brand name, and no visible copy may still say the old company name.
// Two real defects got through a token/placeholder audit: ps and tg lost the whole DATUM clause in the privacy
// sentence, and pt still said Aethon after the rename. Neither is a token violation, so neither audit saw it.
const fs=require('fs'),path=require('path');
const dir=path.join(__dirname,'..','public','i18n');
const BRAND=/\b(DATUM|EON|Forge)\b/;
const URL='datumhq.pages.dev';
let fails=0;const bad=m=>{fails++;console.log('FAIL',m)};
const files=fs.readdirSync(dir).filter(f=>f.endsWith('.json'));
let checked=0,branded=0;
for(const f of files){
  const code=f.replace(/\.json$/,'');
  let d;try{d=JSON.parse(fs.readFileSync(path.join(dir,f),'utf8'))}catch(e){bad(`${code}: unreadable JSON (${e.message})`);continue}
  for(const [k,v] of Object.entries(d)){
    if(typeof v!=='string'||!k)continue;
    checked++;
    if(/Aethon/.test(v))bad(`${code}: still says Aethon in "${k.slice(0,50)}"`);
    if(BRAND.test(k)){
      branded++;
      const missing=['DATUM','EON','Forge'].filter(b=>new RegExp('\\b'+b+'\\b').test(k)&&!v.includes(b));
      if(missing.length)bad(`${code}: "${k.slice(0,60)}" lost ${missing.join(', ')}`);
    }
    if(k.startsWith('Privacy: Files stay')&&!v.includes(URL))bad(`${code}: privacy sentence lost the ${URL} link`);
  }
}
const html=fs.readFileSync(path.join(__dirname,'..','public','index.html'),'utf8');
const stray=[...html.matchAll(/.{0,24}Aethon.{0,24}/g)].map(m=>m[0]).filter(s=>!/window\.Aethon[A-Za-z]*/.test(s));
if(stray.length)bad(`index.html still shows Aethon in visible copy: ${stray[0]}`);
console.log(`languages: ${files.length} | values: ${checked} | values whose source names a brand: ${branded}`);
if(fails){console.log(`BRAND CHECK FAILED (${fails})`);process.exit(1)}
console.log('BRAND CHECK PASSED');process.exit(0);
