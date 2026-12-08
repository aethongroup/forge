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
