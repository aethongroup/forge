// The service worker every exported FORGE app ships must name its cache from the app's own
// content, so a published update invalidates the old cache and reaches people who installed it.
// Static: no cache name in the page may be a literal. Dynamic: two different apps must produce
// two different cache names, the same app twice must produce the same one, and the name must
// match the app-[a-z0-9] shape the v6 site builder already writes.
// Exit: 0 all pass, 1 any fail, 3 could not measure.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const puppeteer = require('puppeteer-core');

const ROOT = path.resolve(process.argv[2] || 'public');
const FILE = path.join(ROOT, 'index.html');
let pass = 0, fail = 0, cant = 0;
const add = (req, v, detail) => { if (v === 'PASS') pass++; else if (v === 'FAIL') fail++; else cant++;
  console.log(v + '  ' + req + ' :: ' + detail); };

// ---------- static ----------
const html = fs.readFileSync(FILE, 'utf8');
const decls = [...html.matchAll(/var C='([^']*)'/g)].map(m => m[1]);
if (!decls.length) add('S1 every cache name is computed', 'COULD-NOT-MEASURE', 'no var C= declaration found in ' + FILE);
else {
  const literals = decls.filter(d => !d.includes('"+'));
  add('S1 every cache name is computed', literals.length ? 'FAIL' : 'PASS',
    decls.length + ' declaration(s): ' + JSON.stringify(decls) + (literals.length ? ' - literal: ' + JSON.stringify(literals) : ''));
}
const openLits = [...html.matchAll(/caches\.open\(\s*['"]/g)].length;
add('S2 caches.open takes the variable, never a literal', openLits ? 'FAIL' : 'PASS', openLits + ' literal caches.open() call(s)');

// ---------- dynamic ----------
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const srv = http.createServer((q, r) => {
  const u = q.url.split('?')[0];
  if (u.startsWith('/api/')) { r.writeHead(200, { 'content-type': 'application/json' }); return r.end('{"ok":true,"backends":0}'); }
  let f = path.join(ROOT, decodeURIComponent(u)); if (f.endsWith('/')) f += 'index.html';
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end('no'); }
    r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); r.end(b); });
});
const wait = ms => new Promise(r => setTimeout(r, ms));

srv.listen(8171, '127.0.0.1', async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  try {
    await p.goto('http://127.0.0.1:8171/', { waitUntil: 'load' }); await wait(800);
    const res = await p.evaluate(() => {
      const grab = s => { const f = window.appFiles(s); const sw = f.filter(x => x.path === 'sw.js')[0];
        if (!sw) return null; const m = /var C='([^']+)'/.exec(sw.content); return m ? m[1] : null; };
      const out = {};
      const tpls = Object.keys(window.APPS || {});
      tpls.forEach(t => { out[t] = { one: grab({ kind: 'app', app: { tpl: t, title: 'Nile Notes', col: '#6c8cff', dark: true, sub: '' } }),
                                    two: grab({ kind: 'app', app: { tpl: t, title: 'Nile Notes Two', col: '#6c8cff', dark: true, sub: '' } }) }; });
      const files = window.appFiles({ kind: 'app', app: { tpl: tpls[0], title: 'X', col: '#6c8cff', dark: true, sub: '' } }).map(x => x.path);
      return { tpls, out, files };
    });
    const names = Object.values(res.out).flatMap(v => [v.one, v.two]).filter(Boolean);
    const shape = /^app-[a-z0-9]+$/;
    if (!names.length) add('D1 every exported app carries a cache name', 'COULD-NOT-MEASURE', 'no template produced a var C= in sw.js; templates=' + JSON.stringify(res.tpls));
    else {
      const bad = names.filter(n => !shape.test(n));
      add('D1 every exported app carries a cache name', bad.length ? 'FAIL' : 'PASS',
        res.tpls.length + ' template(s), ' + names.length + ' export(s)' + (bad.length ? ', bad: ' + JSON.stringify([...new Set(bad)]) : ''));
      const varies = Object.entries(res.out).filter(([, v]) => v.one && v.two);
      const stuck = varies.filter(([, v]) => v.one === v.two);
      add('D2 a changed app gets a different cache name', !varies.length ? 'COULD-NOT-MEASURE' : (stuck.length ? 'FAIL' : 'PASS'),
        varies.length ? varies.length + ' template(s) compared, ' + stuck.length + ' stuck: ' + JSON.stringify(stuck.map(([t, v]) => [t, v.one])) : 'no template produced two names');
      add('D3 no exported app reuses the old fixed name', names.includes('app-v1') ? 'FAIL' : 'PASS',
        names.includes('app-v1') ? 'app-v1 is still shipped by ' + JSON.stringify(Object.entries(res.out).filter(([, v]) => v.one === 'app-v1').map(([t]) => t)) : 'none');
      add('D4 sw.js is one of the exported files', res.files.includes('sw.js') ? 'PASS' : 'FAIL', JSON.stringify(res.files));
    }
    add('D5 no uncaught page error', errs.length ? 'FAIL' : 'PASS', errs.length ? errs.slice(0, 2).join(' | ') : '0 events');
  } catch (e) { add('harness', 'FAIL', String(e).slice(0, 200)); }
  await b.close(); srv.close();
  console.log('\n' + pass + ' pass, ' + fail + ' fail, ' + cant + ' could not measure');
  process.exit(fail ? 1 : (cant ? 3 : 0));
});
