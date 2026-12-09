/* SEO gate: the three things a search engine reads, present and agreeing with each other.
   They are mechanical, which is exactly why they rot silently: nobody notices a missing canonical until
   a duplicate host is indexed, and nobody notices a missing sitemap until nothing is indexed at all.
   This gate states the host it expects and fails if any of the three points somewhere else. */
const fs=require('fs'),path=require('path');
const ROOT=path.join(__dirname,'..','public');
const HOST='https://aethonforge.pages.dev';
let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
const html=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');
const canon=(html.match(/<link rel="canonical" href="([^"]+)">/g)||[]);
ok(canon.length===1,'exactly one rel=canonical tag (found '+canon.length+')');
if(canon.length===1){
  const href=canon[0].replace(/.*href="([^"]+)".*/,'$1');
  ok(href===HOST+'/','the canonical URL is the site itself ('+href+')');
}
const robotsPath=path.join(ROOT,'robots.txt');
ok(fs.existsSync(robotsPath),'public/robots.txt exists');
if(fs.existsSync(robotsPath)){const robots=fs.readFileSync(robotsPath,'utf8');
  ok(/^User-agent:\s*\*/mi.test(robots),'robots.txt names a user agent');
  const sm=(robots.match(/^Sitemap:\s*(\S+)/mi)||[])[1];
  ok(sm===HOST+'/sitemap.xml','robots.txt points at this site sitemap ('+(sm||'none')+')');
  ok(/^Disallow:\s*\/auth\b/mi.test(robots),'robots.txt keeps the sign-in page out of the index');
}
const smPath=path.join(ROOT,'sitemap.xml');
ok(fs.existsSync(smPath),'public/sitemap.xml exists');
if(fs.existsSync(smPath)){
  const xml=fs.readFileSync(smPath,'utf8');
  const locs=[...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]);
  ok(/^<\?xml/.test(xml.trim()),'sitemap.xml starts with an XML declaration');
  ok(locs.length>0,'sitemap.xml lists at least one URL (found '+locs.length+')');
  ok(locs.every(u=>u.startsWith(HOST+'/')),'every sitemap URL is on '+HOST);
  ok(locs.includes(HOST+'/'),'the site itself is in the sitemap');
}
console.log(fails?('SEO CHECK FAILED ('+fails+')'):'SEO CHECK PASSED');
process.exit(fails?1:0);
