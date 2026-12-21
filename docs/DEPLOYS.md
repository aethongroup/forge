# Deploys: how each one was made, and how to repeat it

The site is deployed from a payload, not from this repository's `public/`:
`scripts/deploy-from-payload.sh --tag <payload tag>` resolves the release, refuses unless the payload
describes itself, deploys that tree plus this repository's `functions/` and `wrangler.toml`, and reads the
live `/version.json` back.

**As of 2026-12-11 that command has only ever been run by hand.** The reason is not a preference: this
repository's Actions do not start (private repository, billing), so there is no CI path in `forge` that can
deploy. A deploy that exists only on one agent's machine is a deploy nobody else can repeat, so the next
step is a workflow in `aethongroup/aethon-desktop`, which does run and already holds the payload.

Until then, every manual deploy is recorded here with the facts needed to redo it.

## 2026-12-11 - version 1.0.30, build forge-vab8b440

- Payload: `forge-payload-v1.0.30`, cut by CI (run `48736021488`, aethon-desktop, commit `9cb9efdd5`).
- Command, from a clean checkout of `aethongroup/forge` at `f3ee7c31`:

      export GH_TOKEN=<github token with repo read>
      export CLOUDFLARE_API_TOKEN=<pages deploy token>
      scripts/deploy-from-payload.sh --tag forge-payload-v1.0.30

- What the checks printed before the upload:

      payload forge-payload-v1.0.30: version 1.0.30 (manifest and tree agree), build forge-vab8b440
        (manifest, version.json and sw.js agree), 244 files
      derived from the payload plus this repo's functions: forge-vab8b440, which is the manifest's build

- Upload: wrangler pages deploy, project `aethonforge`, `--commit-hash f3ee7c31`, 244 files.
- Read-back, which is what makes the deploy done:

      live: build forge-vab8b440 version 1.0.30 - the site is serving what was uploaded

- Why manual: forge's Actions are blocked by billing (the repository is private and stays private by the
  owner's decision), so no workflow in this repository can run.

## 2026-12-12 - version 1.0.36, build forge-v244c714

- Payload: `forge-payload-v1.0.36`, cut by CI (run `48910654611`, aethon-desktop, tag `forge-payload-v1.0.36`).
- Why this one existed: the site was serving 1.0.34 / forge-v242b36f, from before `bc96e76d`, so the page
  was older than main. The payload run refused the tree first with "the tree was changed and never
  restamped": `public/sw.js` carried forge-v242b36f while the tree derived v244c714. Fixed in `c7b7c2f1`.
- Command, from a clean checkout of `aethongroup/forge` at `c7b7c2f1`:

      scripts/deploy-from-payload.sh --tag forge-payload-v1.0.36

- Read-back: `live: build forge-v244c714 version 1.0.36 - the site is serving what was uploaded`.

## 2026-12-12 - version 1.0.37, build forge-vf17b3cd

- Payload: `forge-payload-v1.0.37`, cut by CI (run `48910870519`, aethon-desktop).
- The change: two `#cxtools .chip` rules that never win the cascade, deleted (`be2c6d23`). Proved by
  `tools/chips/cascade.py` against 1.0.36 and re-measured against this deploy: 0 differing computed values
  of 11,592 at 390x844 and of 11,592 at 1440x900, across 84 chips in the normal, .on and [disabled] states,
  and `tools/cssdiff.mjs` reports EQUAL on the pixels at 390x844 in EN dark and AR light.
- Command, from a clean checkout at `be2c6d23`:

      scripts/deploy-from-payload.sh --tag forge-payload-v1.0.37

- Read-back: `live: build forge-vf17b3cd version 1.0.37 - the site is serving what was uploaded`.
- Still typed by hand, which is the next thing to fix here: the script should append its own line, with the
  facts it already prints, so a deploy that does not record itself cannot happen.

## 2026-12-12 - version 1.0.38, build forge-v4daeeb8

- Payload: `forge-payload-v1.0.38`, cut by CI.
- Deployed from commit `6b858c205bb0` by `scripts/deploy-from-payload.sh --tag forge-payload-v1.0.38`.
- Read-back: `live: build forge-v4daeeb8 version 1.0.38 - the site is serving what was uploaded`

## 2026-12-12 - version 1.0.39, build vf88cd2d

- Payload: `forge-payload-v1.0.39`, cut by CI.
- Deployed from commit `b3973a2d8c60` by `scripts/deploy-from-payload.sh --tag forge-payload-v1.0.39`.
- Read-back: `live: build forge-vf88cd2d version 1.0.39 - the site is serving what was uploaded`

## 2026-12-21 - version 1.0.53, build vfd7cc80

- Payload: `forge-web-vfd7cc80`, cut by CI.
- Deployed from commit `64112e49e692` by `scripts/deploy-from-payload.sh --tag forge-web-vfd7cc80`.
- Read-back: `live: build vfd7cc80 version 1.0.53 - the site is serving what was uploaded`

## What this order replaced

Before 2026-12-11 the order was the other way round: ship the site from `public/`, then cut a payload from
a vendored copy of it. Two artifacts that agreed by convention, and a page that could not say which
version it serves, because at deploy time the payload for that build did not exist yet.
