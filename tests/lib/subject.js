/* Before any gate reads pixels, assert the subject is in front. A screenshot gate that photographs something
   else is worse than one that fails: the file gets quoted as evidence for hours. On the web the subject is
   the origin we asked for, the app's title, and a known element of the app being present. */
async function assertSubject(pg, opts) {
  opts = opts || {};
  const want = opts.origin || null;
  const wantTitle = opts.title || 'Forge';
  const marker = opts.marker || '#cx';
  const got = await pg.evaluate((sel) => ({
    href: location.href,
    origin: location.origin,
    title: document.title,
    marker: !!document.querySelector(sel),
    bodyChars: (document.body.innerText || '').length
  }), marker);
  const bad = [];
  if (want && got.origin !== want) bad.push('origin is ' + got.origin + ', expected ' + want);
  if (wantTitle && String(got.title).toLowerCase().indexOf(wantTitle.toLowerCase()) < 0)
    bad.push('title is "' + got.title + '", expected it to name ' + wantTitle);
  if (!got.marker) bad.push('the app element ' + marker + ' is not on the page');
  if (got.bodyChars < 50) bad.push('the page holds ' + got.bodyChars + ' characters of text');
  if (bad.length) {
    console.log('SUBJECT FAIL - refusing to measure pixels: ' + bad.join(' ; '));
    console.log('url read: ' + got.href);
    const e = new Error('wrong subject: ' + bad.join('; '));
    e.subject = got;
    throw e;
  }
  return got;
}
module.exports = { assertSubject };
