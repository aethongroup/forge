/* Recovery code gate: the format the owner keeps and types back.

   A recovery code is the only way to take a store down when the browser that published it is gone - a
   cleared browser, a new phone. The worker stores only its hash and accepts it for removal only. This
   gate holds the format: Crockford base32 so I, L, O and U cannot be misread, grouped 4-4-4, 12
   characters of real randomness, and normalisation that maps what a person actually types back onto it.

   Run: node tests/check-recovery-code.mjs
   Exit 0 = format, uniqueness, alphabet and normalisation all hold; 1 = one of them does not. */
import { recCode, recNorm, recOk } from '/home/sandbox/forge-src/publish/publish-worker.js';
const fail=[]; const chk=(ok,m)=>{console.log((ok?'PASS ':'FAIL ')+m); if(!ok)fail.push(m)};
const codes=new Set(); let bad=0;
for(let i=0;i<2000;i++){const c=recCode(); codes.add(c);
 if(!/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/.test(c)) bad++;}
chk(bad===0,'2000 codes match 4-4-4 Crockford base32 ('+bad+' malformed)');
chk(codes.size>1990,'codes do not repeat: '+codes.size+' distinct of 2000');
chk(!/[ILOU]/.test([...codes].join('').replace(/-/g,'')),'no I, L, O or U anywhere in a code');
const c=recCode();
chk(recNorm(c.toLowerCase())===c.replace(/-/g,''),'lowercase and dashes normalise back to the code');
chk(recNorm(c.replace(/0/g,'O').replace(/1/g,'l'))===c.replace(/-/g,''),'O reads as 0 and l reads as 1');
chk(recOk(c),'a fresh code passes the format check');
chk(!recOk(''),'an empty code does not');
chk(!recOk(c.slice(0,11)),'a short code does not');
console.log(fail.length?'RECOVERY CODE FAILED':'recovery code gate passed');
process.exit(fail.length?1:0);
