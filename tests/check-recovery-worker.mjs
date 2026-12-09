/* Recovery gate, against the live worker: a wrong code must not delete anything.

   The failure that matters is not a rejected code, it is a wrong code that does something. So this gate
   publishes two real stores and never leaves either behind:

     store A - the limiter. Five codes that are one character off are each refused and the store keeps
               answering 200 after every one; the sixth attempt is refused as too many tries even though
               it carries the right code. A is then removed with its key, which is a different path.

     store B - the delete. One wrong code is refused and B still answers 200; the right code removes it
               and the link answers 404.

   Run: node tests/check-recovery-worker.mjs
   Exit 0 = every step held and both stores are gone; 1 = a step failed; 2 = could not publish;
   3 = a store may still be up; 78 = the routes are not deployed yet, so nothing was tested. */
const WORKER = process.env.WORKER || 'https://forge-publish.aethongroup.workers.dev';
const ORIGIN = process.env.ORIGIN || 'https://aethonforge.pages.dev';

if (process.env.WORKER_READY !== '1') {
  console.log('NOT RUN: the recovery routes are not deployed yet. Set WORKER_READY=1 once /recover exists.');
  process.exit(78);
}

const fail = [];
const chk = (ok, m) => { console.log((ok ? 'PASS ' : 'FAIL ') + m); if (!ok) fail.push(m); };

const post = async (p, body) => {
  const r = await fetch(WORKER + p, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const pageStatus = id => fetch(WORKER + '/s/' + id + '/').then(r => r.status).catch(() => 0);
const flip = code => { const c = code.replace(/-/g, ''); return (c[0] === 'A' ? 'B' : 'A') + c.slice(1); };
const publish = () => post('/publish', { name: 'recovery gate (test)', files: [{ path: 'index.html', text: '<!doctype html><title>recovery gate</title><p>gate' }] });

(async () => {
  const A = await publish();
  if (!A.body.ok || !A.body.recovery) { console.log('could not publish A: ' + JSON.stringify(A.body)); process.exit(2); }
  const B = await publish();
  if (!B.body.ok || !B.body.recovery) { console.log('could not publish B: ' + JSON.stringify(B.body)); process.exit(2); }
  console.log('published A=' + A.body.id + ' B=' + B.body.id + ', both with a recovery code');

  /* ---- store A: five wrong codes refused, the sixth refused even with the right one ---- */
  for (let n = 1; n <= 5; n++) {
    const w = await post('/recover', { id: A.body.id, code: flip(A.body.recovery) });
    const up = await pageStatus(A.body.id);
    chk(w.body.ok !== true && up === 200, 'A: wrong code ' + n + ' is refused and the store still answers 200 (' + w.status + ', page ' + up + ')');
  }
  const sixth = await post('/recover', { id: A.body.id, code: A.body.recovery });
  chk(sixth.status === 429 && await pageStatus(A.body.id) === 200,
    'A: the sixth attempt in the hour is refused as too many tries, even with the right code (' + sixth.status + ')');

  /* A comes down with its key: a different path, and it leaves nothing published */
  const delA = await post('/unpublish', { id: A.body.id, key: A.body.key });
  chk(delA.body.ok === true && await pageStatus(A.body.id) === 404, 'A: removed with its key, the link answers 404');

  /* ---- store B: the wrong code does nothing, the right code removes ---- */
  const wrongB = await post('/recover', { id: B.body.id, code: flip(B.body.recovery) });
  const upB = await pageStatus(B.body.id);
  chk(wrongB.body.ok !== true && upB === 200, 'B: a wrong code is refused and the store still answers 200 (' + wrongB.status + ', page ' + upB + ')');

  const rightB = await post('/recover', { id: B.body.id, code: B.body.recovery });
  const goneB = await pageStatus(B.body.id);
  chk(rightB.body.ok === true && goneB === 404, 'B: the right code removes it and the link answers 404 (' + rightB.status + ', page ' + goneB + ')');

  const stray = [];
  for (const id of [A.body.id, B.body.id]) if (await pageStatus(id) !== 404) stray.push(id);
  chk(stray.length === 0, 'neither store is left published (' + JSON.stringify(stray) + ')');

  if (fail.length) { console.log('RECOVERY GATE FAILED: ' + fail.length + ' step(s)'); process.exit(stray.length ? 3 : 1); }
  console.log('recovery gate passed: a wrong code never deletes, the right one does, and the limiter fires');
})().catch(e => { console.log('RECOVERY GATE ERROR ' + (e && e.message)); process.exit(3); });
