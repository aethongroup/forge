/* English function-word leak gate.
   A pack can be 100% full and still hold half-translated sentences: "Read-only browser of
   device storage" sitting inside a finished German pack. Key counts and presence gates cannot
   see that. This scans every non-English pack for the closed set of English function words that
   no language on the list shares, and prints locale + key for each hit.

   Discipline: the baseline may only shrink on its own. Growing it needs --update, which prints
   every entry it adds. A missing baseline is a failure, never a silent fresh start. */
const fs=require('fs'),path=require('path');
const DIR=process.argv.includes('--dir')?process.argv[process.argv.indexOf('--dir')+1]:path.join(__dirname,'..','public','i18n');
const BASE=path.join(__dirname,'en-leak-baseline.txt');
const UPDATE=process.argv.includes('--update');
const WORDS=['the','and','with','your','onto','that','from','this','these','those','their','there','which','while','would','should','because','before','after','about','only'];  // 'into' dropped: it is a real word in xh/zu ("thing"), and the token earns almost nothing
const RXG=new RegExp('(?:^|[^\\p{L}])('+WORDS.join('|')+')(?=[^\\p{L}]|$)','giu');
// The shared audit list is the authority on what legitimately stays Latin: flag a run only when it is
// in neither this list nor the product's own always_latin list. Match whole tokens, never substrings.
const EXEMPT=new Set(['FORGE','Forge AI','DATUM','WhatsApp','aethonforge','i18n'].map(t=>t.toLowerCase()));
let exCount=0;
try{
  const j=JSON.parse(fs.readFileSync(path.join(__dirname,'latin-exemptions.json'),'utf8'));
  for(const c of Object.values(j.classes||{}))for(const v of Object.values(c))if(Array.isArray(v))v.forEach(t=>{if(typeof t==='string'&&t.trim()){EXEMPT.add(t.trim().toLowerCase());exCount++}});
}catch(e){console.log('note: latin-exemptions.json not loaded ('+e.message+') - product list only')}
function leaky(str){let m;RXG.lastIndex=0;while((m=RXG.exec(str))){if(!EXEMPT.has(m[1].toLowerCase()))return true}return false}
const files=fs.readdirSync(DIR).filter(f=>/\.json$/.test(f)&&f!=='en.json').sort();
let scanned=0,strings=0;
const hits=[];
for(const f of files){
  const code=f.replace(/\.json$/,'');
  let d;try{d=JSON.parse(fs.readFileSync(path.join(DIR,f),'utf8'))}catch(e){console.log('FAIL unreadable pack '+code+': '+e.message);process.exitCode=1;continue}
  scanned++;
  for(const k of Object.keys(d)){
    const v=d[k]; if(typeof v!=='string'||!v.trim())continue;
    strings++;
    if(v.trim()===k.trim())continue;          // untranslated: a different gate owns that
    // quoted segments are example commands the person types; they stay English by design
    const bare=v.replace(/"[^"]*"|\u201c[^\u201d]*\u201d|\u00ab[^\u00bb]*\u00bb|\u2018[^\u2019]*\u2019/g,' ');
    if(leaky(bare))hits.push(code+'\t'+k);
  }
}
hits.sort();
const set=new Set(hits);
let base=[];
if(fs.existsSync(BASE))base=fs.readFileSync(BASE,'utf8').split('\n').filter(l=>l.length);
else if(!UPDATE){console.log('FAIL no baseline at '+BASE+' - refusing to invent one. Run with --update to create it and read every entry it prints.');process.exit(1)}
const baseSet=new Set(base);
const grown=hits.filter(h=>!baseSet.has(h));
const shrunk=base.filter(b=>!set.has(b));
const locales=new Set(hits.map(h=>h.split('\t')[0]));
console.log('exempt tokens: '+EXEMPT.size+' ('+exCount+' from the shared latin-exemptions list)');
console.log('packs scanned: '+scanned+' | strings: '+strings+' | function-word hits: '+hits.length+' in '+locales.size+' locales | baseline: '+base.length);
if(UPDATE){
  if(grown.length)console.log('GROWING the baseline by '+grown.length+' entries, every one of them:\n  '+grown.join('\n  '));
  fs.writeFileSync(BASE,hits.join('\n')+'\n');
  console.log('baseline written: '+hits.length+' entries'+(shrunk.length?' (shrank by '+shrunk.length+')':''));
  process.exit(0);
}
if(shrunk.length){
  fs.writeFileSync(BASE,hits.join('\n')+'\n');
  console.log('baseline shrank by '+shrunk.length+' (rewritten, '+hits.length+' left):\n  '+shrunk.slice(0,10).join('\n  '));
}
if(grown.length){
  console.log('ENGLISH FUNCTION WORDS IN '+grown.length+' strings - half-translated sentences:');
  console.log('  '+grown.slice(0,40).join('\n  ')+(grown.length>40?'\n  ... '+(grown.length-40)+' more':''));
  console.log('GATE FAILED: '+grown.length+' new English leak(s). Fix the packs, or add an entry to the baseline deliberately with --update (it prints every entry it adds).');
  process.exit(1);
}
if(scanned<90||strings<1000){console.log('GATE FAILED: harness looks broken - only '+scanned+' packs / '+strings+' strings read.');process.exit(1)}
console.log('ENGLISH LEAK CHECK PASSED');
