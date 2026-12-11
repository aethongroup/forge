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

## What this order replaced

Before 2026-12-11 the order was the other way round: ship the site from `public/`, then cut a payload from
a vendored copy of it. Two artifacts that agreed by convention, and a page that could not say which
version it serves, because at deploy time the payload for that build did not exist yet.
