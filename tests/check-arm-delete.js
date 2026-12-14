#!/usr/bin/env node
/* A delete has to be pressed twice, on the control, and the control has to say what it is removing.
 *
 * The reason this is pressed rather than read: confirm() never failed in a browser that answered it, and
 * every desktop build answered it. It failed only where nobody was looking - the WebView the app is
 * opened in - so a diff saying "confirm( is gone" proves the text changed and nothing about the press.
 * This test presses: it builds a real generated app in an iframe, seeds one row, clicks delete once and
 * checks the row is still there and the button now names it, then clicks again and checks the row is gone.
 *
 * Exit 0 pass, 1 fail, 78 cannot run.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');

const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'public');
function notRun(why) { console.log('NOT RUN: ' + why); process.exit(78); }
function fail(why) { console.log('FAIL: ' + why); process.exitCode = 1; }
if (!fs.existsSync(path.join(PUB, 'index.html'))) notRun('no public/index.html');
const PPT = process.env.PPT;
if (!PPT) notRun('PPT is not set (path to puppeteer-core)');
let puppeteer;
try { puppeteer = require(PPT); } catch (e) { notRun('cannot load puppeteer-core from PPT: ' + e.message); }
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
if (!fs.existsSync(CHROME)) notRun('no Chrome at ' + CHROME);

function serve(dir) {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/' || p === '') p = '/index.html';
    const f = path.join(dir, p);
    if (!f.startsWith(dir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('no'); }
    res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}

(async () => {
  const srv = await serve(PUB);
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844 });
    await page.goto('http://127.0.0.1:' + srv.address().port + '/index.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForFunction('typeof window.genApp === "function" && typeof window.APPD === "object"', { timeout: 20000 });

    const built = await page.evaluate(() => {
      const keys = Object.keys(window.APPD || {});
      const key = keys.indexOf('notes') >= 0 ? 'notes' : keys[0];
      if (!key) return { error: 'no app templates are registered' };
      const g = window.genApp(key, 'en', 'fg:armtest:');
      if (!g || !g.js || !g.body) return { error: 'genApp(' + key + ') produced no body/js' };
      try { localStorage.setItem('fg:armtest:d', JSON.stringify([{ t: 'Buy milk' }])); } catch (e) {}
      const f = document.createElement('iframe');
      f.id = 'armframe'; f.style.cssText = 'width:390px;height:600px;border:0';
      document.body.appendChild(f);
      const d = f.contentDocument;
      d.open();
      d.write('<!doctype html><html><head><meta charset="utf-8"><style>body{font:16px system-ui;margin:0;padding:12px}</style></head><body>' + g.body + '<script>' + g.js + '<\/script></body></html>');
      d.close();
      return { key: key, rows: d.querySelectorAll('#l .card, #l li').length };
    });
    if (built.error) { fail(built.error); }
    else {
      const ok = built.rows >= 1;
      if (!ok) fail('the ' + built.key + ' app rendered ' + built.rows + ' rows, so there was no delete to press');
      else console.log('ok   ' + built.key + ' app built from its template with ' + built.rows + ' row');
    }

    /* one press: nothing is removed, and the button itself becomes the question */
    const first = await page.evaluate(() => {
      const d = document.getElementById('armframe').contentDocument;
      const btn = Array.prototype.slice.call(d.querySelectorAll('#l .card button, #l li button')).pop();
      if (!btn) return { error: 'no delete button in the row' };
      const rows = () => d.querySelectorAll('#l .card, #l li').length;
      const before = rows();
      const label0 = btn.textContent;
      btn.click();
      return { before: before, after: rows(), label0: label0, label1: btn.textContent, armed: btn.getAttribute('data-armed'), cls: btn.className };
    });
    if (first.error) fail(first.error);
    else {
      const stillThere = first.after === first.before;
      const named = /Buy milk/.test(first.label1);
      const stateOnControl = first.armed === '1' && /armed/.test(first.cls) && first.label1 !== first.label0;
      if (!stillThere) fail('the first press deleted the row, so there was no question to answer');
      else console.log('ok   first press: the row is still there (' + first.before + ' before, ' + first.after + ' after)');
      if (!named) fail('the armed button does not name what it will delete: "' + first.label1 + '"');
      else console.log('ok   first press: the button names the row it will delete - "' + first.label1 + '"');
      if (!stateOnControl) fail('the armed state is not on the control itself (data-armed=' + first.armed + ', class=' + first.cls + ')');
      else console.log('ok   first press: the armed state is the control\'s own text and class');
    }

    /* pressing somewhere else cancels it, and the label comes back */
    const cancel = await page.evaluate(() => {
      const d = document.getElementById('armframe').contentDocument;
      const btn = Array.prototype.slice.call(d.querySelectorAll('#l .card button, #l li button')).pop();
      if (!btn || btn.getAttribute('data-armed') !== '1') return { error: 'the button was not armed for the cancel check' };
      const label = btn.textContent;
      d.body.click();
      return { label: label, after: btn.textContent, armed: btn.getAttribute('data-armed'), rows: d.querySelectorAll('#l .card, #l li').length };
    });
    if (cancel.error) fail(cancel.error);
    else {
      const restored = cancel.armed !== '1' && cancel.after !== cancel.label && cancel.rows === 1;
      if (!restored) fail('a press elsewhere did not cancel the armed button (' + cancel.label + ' -> ' + cancel.after + ', armed=' + cancel.armed + ', rows=' + cancel.rows + ')');
      else console.log('ok   a press anywhere else cancels it: "' + cancel.label + '" -> "' + cancel.after + '", row kept');
    }

    /* two presses: the row goes */
    const second = await page.evaluate(() => {
      const d = document.getElementById('armframe').contentDocument;
      const btn = Array.prototype.slice.call(d.querySelectorAll('#l .card button, #l li button')).pop();
      if (!btn) return { error: 'no delete button for the second press' };
      btn.click();
      const armed = btn.getAttribute('data-armed');
      const named = btn.textContent;
      btn.click();
      return { armed: armed, named: named, rows: d.querySelectorAll('#l .card, #l li').length };
    });
    if (second.error) fail(second.error);
    else {
      if (second.rows !== 0) fail('two presses left ' + second.rows + ' rows, so the second press did not delete');
      else console.log('ok   second press on the same button deletes: 1 row -> ' + second.rows + ' (armed text was "' + second.named + '")');
    }

    /* say(): a message drawn in the page, not handed to the host */
    const said = await page.evaluate(() => {
      window.say('A message that has to be visible');
      const d = document.getElementById('askdlg');
      const out = { present: !!d, text: d ? d.textContent : '', buttons: d ? d.querySelectorAll('button').length : 0 };
      const b = d && d.querySelector('button');
      if (b) b.click();
      out.closed = !document.getElementById('askdlg');
      return out;
    });
    const saidOk = said.present && /A message that has to be visible/.test(said.text) && said.buttons === 1 && said.closed;
    if (!saidOk) fail('say() did not draw a one-button message in the page (present=' + said.present + ', buttons=' + said.buttons + ', closed=' + said.closed + ')');
    else console.log('ok   say() draws the message in the page and closes on OK');
  } finally {
    await browser.close();
    srv.close();
  }
  console.log('\n' + (process.exitCode ? 'FAILED' : 'PASSED') + ': a delete is pressed twice, on the control, and it says what it removes.');
})().catch((e) => { console.log('FAIL: ' + (e && e.message || e)); process.exitCode = 1; });
