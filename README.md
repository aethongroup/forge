# Forge (by DATUM) - source

The complete source of https://aethonforge.pages.dev. Plain static site plus Cloudflare Pages Functions.

## What is here
- `public/` - the page, the service worker, the 96 i18n packs (`public/i18n/`), icons.
- `functions/` - the Pages Functions: `api/ai.js` (copy), `chat.js`, `code.js`, `forge.js`, `translate.js`, `ai-status.js`, `health.js`, and the shared model access in `_llm.js`.
- `tests/` - the gates. `check-i18n-ui.js`, `check-en-leak.js` (with `latin-exemptions.json`, `en-leak-baseline.txt`, `needs-reader.txt`), `check-orphan.js`, and the rest.
- `scripts/ship.sh` - gates, cache bump, deploy, live verify.
- `scripts/verify-build.sh` - post-deploy check: served page, served sw.js and /health must all match the build on disk. Read-only.
- `guide/`, `icon-pack/`, `tools/`, `publish/`.

## Restore from the bundle
The durable copy lives in the company Google Drive as `forge-src.bundle` (a git bundle: the full history in one file).

    git clone forge-src.bundle forge
    cd forge
    bash scripts/verify-build.sh      # compares this checkout with the live site

## Deploy
    export PPT=/path/to/node_modules/puppeteer-core   # the gates drive a browser
    bash scripts/ship.sh                              # gates -> deploy -> live verify

Never ship without the gates. `verify-build.sh` is the check that the deploy is the code you think it is.

## Rules this repo follows
- Zero cost: no paid tiers, no card.
- Every program carries 98 languages, self-hosted at `/i18n/<code>.json`.
- A new string is a new asked key, so it needs the full locale pass. Shona is a named exception and is never hand-written.
- An emoji inside a control that carries meaning is drawn as inline SVG with `currentColor`, never typed.
- The English-leak baseline may only shrink on its own; growing it needs `--update`, which prints every entry it adds.
- No throwaway publishes.

## Push (update the durable copy)
A bundle is a whole repository in one file, so pushing is: re-bundle, then overwrite the Drive file.

    git bundle create /tmp/forge-src.bundle --all
    # then: google-drive update --file-id <the forge-src.bundle id> --file-path /tmp/forge-src.bundle

Keep the same file id so the link never changes. `git bundle verify` on the downloaded file proves it is a complete history.

## What the deployer assumes about the machine it runs on

`scripts/ship.sh` is the only thing that publishes aethonforge. It assumes an environment; the GitHub
workflow builds that environment in its install step, and a fresh sandbox does not have it. The list, so
nobody has to rediscover it from an `ERR_CONNECTION_REFUSED`:

- `node` and a Chrome binary at `/usr/bin/google-chrome` (the browser gates hardcode that path).
- `puppeteer-core` and `jsqr` in a `node_modules` the gates can see, named by `PPT` and `JSQR`.
- `python3` with Pillow (`check-open-layer` counts colours in a screenshot with it). Without it that gate
  now reports NOT RUN and exits 78 instead of crashing.
- A static server on `127.0.0.1:8099` serving `public/`, already running before the chain starts. The
  workflow starts one in the Ship step; a sandbox has to start it by hand or `check-glass` and the other
  half-A browser gates fail with a connection refused.
- `/tmp/forge/site-preview` for `verify-live.sh`, and the Cloudflare API token either in
  `CLOUDFLARE_API_TOKEN` or at its vault path. CI passes the workflow secret instead.

Half A and half B each stamp the tree they gated and the deploy refuses to run unless both stamps match the
tree it is about to stage, so a full ship is: `--gates-a`, then `--gates-b`, then `SKIP_GATES=1`.
