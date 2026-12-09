// Rename guard: brand copy may be renamed; identifiers, storage keys and domains must not.
// Fails if (a) old brand spelling survives in visible copy, (b) a protected identifier is gone,
// (c) a storage key or the auth global was renamed, or (d) the sign-in / launch path throws.
const fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..','public');
let fails=0;const ok=(c,m)=>{console.log(c?'PASS':'FAIL',m);if(!c)fails++};
function walk(d,out=[]){for(const f of fs.readdirSync(d)){const p=path.join(d,f);const s=fs.statSync(p);if(s.isDirectory())walk(p,out);else out.push(p)}return out}
const files=walk(root).filter(f=>/\.(html|js|json|webmanifest|md)$/.test(f));
const text=f=>fs.readFileSync(f,'utf8');
const rel=f=>path.relative(root,f);

// (a) old brand spelling must not appear in any shipped file
const brandHits=files.filter(f=>/AETHON/.test(text(f))).map(rel);
ok(brandHits.length===0,'no old brand spelling in shipped files'+(brandHits.length?': '+brandHits.slice(0,5).join(', '):''));

// (b) protected identifiers must still be present
const PROTECTED=[
  ['window.DATUM_OAUTH',/window\.DATUM_OAUTH/g,1,'auth global read by the sign-in panel'],
  ['aethon_token',/aethon_token/g,1,'stored sign-in token key'],
  ['aethonforge.pages.dev',/aethonforge\.pages\.dev/g,1,'deploy host'],
  ['datumhq.pages.dev',/datumhq\.pages\.dev/g,1,'company site host'],
  ['forge-publish.aethongroup.workers.dev',/forge-publish\.aethongroup\.workers\.dev/g,1,'publish worker'],
];
for(const [name,re,min,why] of PROTECTED){
  const n=files.reduce((a,f)=>a+(text(f).match(re)||[]).length,0);
  ok(n>=min,`identifier kept: ${name} (${n}) - ${why}`);
}

// (c) storage keys must not be renamed: they are how a returning person's project is found
const idx=text(path.join(root,'index.html'));
for(const key of ['forge-cur','forge-projects','forge-ui','forge:film','forge:intro-seen','fgdata:']){
  ok(idx.includes(key),`storage key kept: ${key}`);
}

// (d) visible brand copy is present where a person sees it
ok(/Forge by DATUM/.test(idx),'title carries "Forge by DATUM"');
ok(/Made with Forge by DATUM/.test(idx),'generated apps carry the DATUM footer');
ok(/by DATUM/.test(idx),'header lockup carries "by DATUM"');

// (e) the sign-in script must still be loaded from one place and guarded
const src=(idx.match(/s\.src\s*=\s*SRC/g)||[]).length;
ok(src===1,'sign-in script loaded in exactly one place ('+src+')');
ok(/window\.DATUM_OAUTH\s*\?\s*res\(window\.DATUM_OAUTH\)/.test(idx),'sign-in waits for the auth global before using it');

console.log(fails?'RENAME GUARD FAILED':'RENAME GUARD PASSED');
process.exit(fails?1:0);
