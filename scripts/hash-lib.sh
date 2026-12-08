#!/usr/bin/env bash
# One source of truth for the two tree hashes. ship.sh gates on these numbers and
# scripts/check-hash-probe.sh proves they can still tell one build from another, so both call these
# functions instead of each carrying a copy. A probe that tests a copy tests the copy.
#
# The build id is the only thing the ship rewrites between gating and staging, so it is normalised out of
# every file that carries it: sw.js, index.html, version.json. Leave one of them out and the staged tree
# is one id newer than the gated tree, which refuses every deploy while looking like a gate problem.
# Files that carry the id are excluded from the raw file list on purpose, so they are hashed exactly once,
# through the normalising sed.

tree_hash(){ { find public functions -type f ! -name sw.js ! -name index.html ! -name version.json -print0 2>/dev/null | sort -z | xargs -0 sha256sum;
  sed "s/forge-v[0-9]*/forge-vX/g" public/sw.js | sha256sum
  sed "s/forge-v[0-9]*/forge-vX/g" public/index.html | sha256sum
  sed "s/forge-v[0-9]*/forge-vX/g" public/version.json | sha256sum; sha256sum wrangler.toml; } | sha256sum | cut -d" " -f1; }

stage_hash(){ { cd "$STAGE" && find public functions -type f ! -name sw.js ! -name index.html ! -name version.json -print0 2>/dev/null | sort -z | xargs -0 sha256sum;
  sed "s/forge-v[0-9]*/forge-vX/g" public/sw.js | sha256sum
  sed "s/forge-v[0-9]*/forge-vX/g" public/index.html | sha256sum
  sed "s/forge-v[0-9]*/forge-vX/g" public/version.json | sha256sum; sha256sum wrangler.toml; } | sha256sum | cut -d" " -f1; }
