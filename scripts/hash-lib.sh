#!/usr/bin/env bash
# The gate stamp hash, and nothing else. This file used to call tree_hash "the build id"; it does not any
# more, because a second derivation of the id is how the same bytes came to have two ids at once. The id is
# derived by build-id.py at a pinned commit (scripts/build-id.sh); what is here only tells the gates whether
# the tree changed under them. ship.sh gates on these numbers and
# scripts/check-hash-probe.sh proves they can still tell one build from another, so both call these
# functions instead of each carrying a copy. A probe that tests a copy tests the copy.
#
# The build id is the only thing the ship rewrites between gating and staging, so it is normalised out of
# every file that carries it: sw.js, index.html, version.json. Leave one of them out and the staged tree
# is one id newer than the gated tree, which refuses every deploy while looking like a gate problem.
# Files that carry the id are excluded from the raw file list on purpose, so they are hashed exactly once,
# through the normalising sed.
#
# Two guards, and neither is sufficient alone. This hash covers the code, and it normalises the build id,
# so a tree whose counter says v147 and one whose counter says v148 hash the same. The counter check in
# ship.sh covers the build id by comparing it to what live serves. That is why the ship refused to put
# v147 over a live v148 on 9 Dec, and why this hash could not have caught it: the two trees differ in the
# one field this function rewrites. Before treating the counter check as redundant next to the hash, note
# that removing it leaves a stale counter able to carry a stamp it did not earn.

tree_hash(){ { find public functions -type f ! -name sw.js ! -name index.html ! -name version.json -print0 2>/dev/null | sort -z | xargs -0 sha256sum;
  sed "s/forge-v[0-9a-z]*/forge-vX/g" public/sw.js | sha256sum
  sed "s/forge-v[0-9a-z]*/forge-vX/g" public/index.html | sha256sum
  sed -e "s/forge-v[0-9a-z]*/forge-vX/g" -e "s/\"deploy\":\"[^\"]*\"/\"deploy\":\"vID\"/" public/version.json | sha256sum; sha256sum wrangler.toml; } | sha256sum | cut -d" " -f1; }

stage_hash(){ { cd "$STAGE" && find public functions -type f ! -name sw.js ! -name index.html ! -name version.json -print0 2>/dev/null | sort -z | xargs -0 sha256sum;
  sed "s/forge-v[0-9a-z]*/forge-vX/g" public/sw.js | sha256sum
  sed "s/forge-v[0-9a-z]*/forge-vX/g" public/index.html | sha256sum
  sed -e "s/forge-v[0-9a-z]*/forge-vX/g" -e "s/\"deploy\":\"[^\"]*\"/\"deploy\":\"vID\"/" public/version.json | sha256sum; sha256sum wrangler.toml; } | sha256sum | cut -d" " -f1; }
