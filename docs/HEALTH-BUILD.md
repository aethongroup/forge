# /api/health must report the deployment it is

Measured 17 Dec 18:09 EET, deploy run 50081898077:

    page meta build   vaacfd55
    build.json id     vaacfd55   source_commit 204f7a74
    version.json      vaacfd55   1.0.45   source_commit 204f7a74
    /api/health       v13bb264    <- two deploys behind the page it answers beside

The endpoint answered with a typed constant, so it outlived the build it named. Nothing read it,
so nothing noticed.

## The two halves, which belong together

1. `functions/api/health.js` reads the deployment's own `build.json` at request time and answers
   with that id, its commit and its version. It cannot disagree with the deploy, because the deploy
   writes the document it reads. If the record cannot be read it answers `build: null` rather than
   naming a build it is not; `ok` stays true, because the worker answering is what health means.
2. `tools/check-served-provenance.mjs` R4 reads `/api/health` and fails when the build it names is
   not `build.json`'s id. On the deploy above it fails with:
   `/api/health says "v13bb264" while build.json id is "vaacfd55"`.

A surface that reports a build and is not checked will drift, every time. R4 is what watches it.

## Proved

- R4 on the live origin: 3 pass, 1 fail, and the fail names health and both ids.
- The function, run locally with a stubbed ASSETS: a deployment record of vaacfd55 answers
  `build: "vaacfd55"`; a missing record answers `build: null`; a reader that throws answers
  `build: null` with 200. It never invents an id.

If the site serves /api/health from an existing `_worker.js` rather than `functions/`, the same
three lines go there and the rule does not change.
