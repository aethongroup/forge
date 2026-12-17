// /api/health answers with the build this deployment actually is, read from the deployment's own
// build.json - the document the deploy writes from its derivation. It used to answer with a typed
// constant, so it reported v13bb264 for two deploys while the page beside it served vaacfd55.
// A surface that reports a build and is not checked will drift; this one now cannot disagree with
// the deploy, because it reads the deploy's own record at request time.
//
// Drop in at functions/api/health.js (or fold the same three lines into an existing _worker.js).
export async function onRequestGet(context) {
  const { request, env } = context;
  let build = null, source_commit = null, version = null;
  try {
    const url = new URL('/build.json', request.url);
    const res = env && env.ASSETS ? await env.ASSETS.fetch(url) : await fetch(url.toString(), { cf: { cacheTtl: 0 } });
    if (res && res.ok) {
      const doc = await res.json();
      build = typeof doc.id === 'string' ? doc.id : null;
      source_commit = typeof doc.source_commit === 'string' ? doc.source_commit : null;
      version = typeof doc.version === 'string' ? doc.version : null;
    }
  } catch (e) {
    build = null;
  }
  // A health endpoint that cannot read the deployment's record says so, rather than naming a build
  // it is not. ok stays true: the worker is answering, which is what health means.
  // `source` is the marker that says THIS handler answered. If a response has no source field, the
  // route is still served by the old constant-writing handler - a patch applied but not served,
  // which would otherwise look exactly like the bug still being there.
  return new Response(JSON.stringify({ ok: true, service: 'forge', build, source_commit, version, source: 'build.json' }), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}
