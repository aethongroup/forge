// Dictionary sanity: every app language must be complete, non-empty, and written in its own script.
const fs=require('fs'),path=require('path');
const dir=path.join(__dirname,'..','public','i18n','apps');
const EXP={ru:'cyr',uk:'cyr',bg:'cyr',be:'cyr',mk:'cyr',tg:'cyr',kk:'cyr',ky:'cyr',mn:'cyr',el:'grek',fa:'arab',ur:'arab',ps:'arab',sd:'arab',ug:'arab',he:'hebr',yi:'hebr',hi:'deva',mr:'deva',ne:'deva',bn:'beng',gu:'gujr',pa:'guru',ta:'taml',te:'telu',kn:'knda',ml:'mlym',si:'sinh','zh-CN':'han','zh-TW':'han',ja:'hani',ko:'hang',th:'thai',am:'ethi',ka:'geor',hy:'armn',my:'mymr',km:'khmr',lo:'laoo'};
const R={arab:[0x600,0x6ff],cyr:[0x400,0x4ff],grek:[0x370,0x3ff],hebr:[0x590,0x5ff],deva:[0x900,0x97f],beng:[0x980,0x9ff],gujr:[0xa80,0xaff],guru:[0xa00,0xa7f],taml:[0xb80,0xbff],telu:[0xc00,0xc7f],knda:[0xc80,0xcff],mlym:[0xd00,0xd7f],sinh:[0xd80,0xdff],han:[0x4e00,0x9fff],hani:[0x3040,0x30ff],hang:[0xac00,0xd7af],thai:[0xe00,0xe7f],ethi:[0x1200,0x137f],geor:[0x10a0,0x10ff],armn:[0x530,0x58f],mymr:[0x1000,0x109f],khmr:[0x1780,0x17ff],laoo:[0xe80,0xeff]};
/* A NAMED exception, shared with the app-i18n gate so the reason lives in one place: a locale listed in
   tests/app-i18n-allow.json may lack keys, and every build prints how many and why. Nothing else is excused,
   and the count is printed so a growing gap is visible rather than silent. */
let ALLOW={};try{ALLOW=JSON.parse(fs.readFileSync(path.join(__dirname,'app-i18n-allow.json'),'utf8'))||{}}catch(e){ALLOW={}}
const files=fs.readdirSync(dir).filter(f=>f.endsWith('.json'));
let fails=0;const bad=m=>{fails++;console.log('FAIL',m)};
let ref=null;
files.forEach(f=>{const c=f.replace('.json','');let d;try{d=JSON.parse(fs.readFileSync(path.join(dir,f),'utf8'))}catch(e){return bad(c+' invalid JSON')}
 if(!ref)ref=Object.keys(d);
 const miss=ref.filter(k=>d[k]===undefined);
 if(miss.length&&ALLOW[c])console.log('ALLOWED '+c+': '+miss.length+' app keys left in English on purpose: '+ALLOW[c]+' :: '+c+' missing '+miss.length+' keys, first: '+JSON.stringify(miss[0]));
 else if(miss.length)bad(c+' missing '+miss.length+' keys');
 const empty=Object.keys(d).filter(k=>!String(d[k]||'').trim());if(empty.length)bad(c+' empty values: '+empty.slice(0,4).join('|'));
 const exp=EXP[c];if(!exp)return;
 let inR=0,letters=0;Object.values(d).forEach(v=>{for(const ch of String(v)){const cp=ch.codePointAt(0);if(!/[A-Za-z\u00C0-\u024F]/.test(ch)&&cp<0x370)continue;letters++;if(cp>=R[exp][0]&&cp<=R[exp][1])inR++}});
 const fr=letters?inR/letters:0;if(fr<0.5)bad(c+' not written in '+exp+' script ('+Math.round(fr*100)+'%)');
});
console.log(files.length+' app dictionaries checked');console.log(fails?fails+' problem(s)':'ALL DICTIONARY CHECKS PASSED');process.exit(fails?1:0);
