import fs from 'node:fs';
import assert from 'node:assert/strict';
const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const required = [
  "id='fpbinspector'", "id='fpbtext'", "id='fpbhref'", "id='fpbsrc'",
  "id='fpbalt'", "id='fpbclass'", "id='fpbid'", "id='fpbcolor'",
  "id='fpbbg'", "id='fpbpadding'", "id='fpbradius'", "id='fpbduplicate'",
  "function safeUrl(value)", "function validCssLength(value)",
  "node.textContent=value", "node.setAttribute('href',href)",
  "node.setAttribute('src',src)", "node.setAttribute('alt',value)",
  "node.style.backgroundColor=value", "node.style[id==='fpbpadding'?'padding':'borderRadius']=value",
  "node.cloneNode(true)", "addEventListener('input',function(){applyInspector(id)})"
];
for (const token of required) assert.ok(html.includes(token), `Missing inspector feature: ${token}`);
assert.match(html, /<iframe id='fpbpreview'[^>]*sandbox=''/, 'Page preview must remain sandboxed');
console.log(`Page Inspector static checks passed (${required.length + 1} assertions).`);
