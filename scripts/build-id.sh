#!/bin/bash
# The one derivation, fetched at a pinned commit rather than copied.
#
# A copy in this repository would drift from the original, and the whole reason the id moved today is that two
# functions disagreed about the same bytes: this lane's tree_hash said forge-v77a5a69, build-id.py said vedaac4e
# for the served bytes, and a merged hash said something else again. The tool lives in aethon-desktop with the
# products.json that declares each product's roles, and it is read here at a commit that cannot change under us.
#
# Usage: scripts/build-id.sh <repo-root>   -> prints "build <id>", "server <id>", "deploy <id>",
#                                           and "tree <sha>" - the commit the bytes came from.
#
# Pinned at c0e0e951, not at the tool's last own commit (55e318a2): the tool prints the commit it read from
# that revision, and products.json at c0e0e951 is the one where every product declares the repo that owns its
# tree, so a path without an owner cannot happen again. Measured on one tree, all four ids unchanged:
# 8c682c54 printed build v1964d28 / server v8b2c381 / deploy v3cbee95 with no tree line, and this pin prints
# the same three plus tree 73f4f457 - a reporting change, not a new derivation.
set -uo pipefail
# 2026-12-15: moved from c0e0e951 to 9821065. The old pin ran ID_DEF 2, two definitions behind the tool's own
# (definition 3 hashes the product version in, definition 4 covers every git-tracked byte instead of a
# hand-maintained skip list), and its server and deploy numbers were derived under that older recipe.
# 2026-12-21: moved from 9821065 to 3c2b9674. That pin predates the change that makes the version come from the
# tree being hashed rather than from a package.json beside it, and the two derive DIFFERENT ids for the same
# bytes: on a worktree of aethongroup/forge 5f21710, the old pin printed vdba2ff6 and the current tool printed
# vfd7cc80, both claiming definition 4. The site's packer uses the current tool, so a deploy that re-derives
# with the old pin refuses every correct payload - which is what it did on 2026-12-21, in the middle of a
# deploy that had already passed the digest and the three in-tree id checks.
PIN=f7764b098d95bd2e6d8fdcac69f466b162c86095
TOKEN=${GITHUB_TOKEN:-$(cat /home/sandbox/.vault/github-pat-aethon-ci-agent-b4ca71/password 2>/dev/null)}
DIR=/tmp/forge-build-id-$PIN
OUT=$DIR/build-id.py
mkdir -p "$DIR"
if [ ! -s "$OUT" ] || [ ! -s "$DIR/products.json" ] || [ ! -s "$DIR/content-id.json" ]; then
  [ -n "$TOKEN" ] || { echo "FAIL: no token to read the pinned tool at $PIN, so the id cannot be derived"; exit 1; }
  curl -fsSL -H "authorization: token $TOKEN" -H 'accept: application/vnd.github.raw' \
    "https://api.github.com/repos/aethongroup/aethon-desktop/contents/tools/release/build-id.py?ref=$PIN" -o "$OUT" \
    || { echo "FAIL: could not fetch build-id.py at $PIN"; exit 1; }
  # products.json travels with it: the tool reads each product's declared roles from the file beside itself,
  # and a tool fetched without it has no definitions and refuses every product.
  curl -fsSL -H "authorization: token $TOKEN" -H 'accept: application/vnd.github.raw' \
    "https://api.github.com/repos/aethongroup/aethon-desktop/contents/tools/release/products.json?ref=$PIN" -o "$DIR/products.json" \
    || { echo "FAIL: could not fetch products.json at $PIN"; exit 1; }
  # content-id.json travels with it too: the tool reads the id's declared width from the file beside itself
  # (forge is declared 7 hex, every other product 12) and refuses to derive anything without it. Measured
  # 2026-12-29: this fetch list was short by exactly this file.
  curl -fsSL -H "authorization: token $TOKEN" -H 'accept: application/vnd.github.raw' \
    "https://api.github.com/repos/aethongroup/aethon-desktop/contents/tools/release/content-id.json?ref=$PIN" -o "$DIR/content-id.json" \
    || { echo "FAIL: could not fetch content-id.json at $PIN, so the id's width cannot be read"; exit 1; }
  python3 -c "import ast,sys;ast.parse(open('$OUT').read())" || { echo "FAIL: the fetched build-id.py does not parse"; exit 1; }
  grep -q "from-roots" "$OUT" || { echo "FAIL: the pinned build-id.py has no --from-roots, so it predates the roles split"; exit 1; }
fi
ROOT="${1:-.}"
# 2026-12-15: the BUILD id comes from --from-tree, the mode the payload guard reads, because the two modes
# disagree on one tree and only one of them can be what the tree is. Measured on forge 93352dc, same tool:
#   --from-tree public   v13bb264   244 files: every git-tracked file under public/, _headers and _redirects
#                                   included
#   --from-roots .       v90b66e5   241 files: products.json's `excluded` list (_*) still drops version.json,
#                                   _headers and _redirects
# Same bytes, different file set, so a different hash. Definition 4 says the id covers every tracked byte that
# ships, and _headers/_redirects change what Pages serves, so --from-tree asks the right question and
# --from-roots is stale: product_ids() still passes spec["excluded"], the list definition 4 removed. The fix
# belongs in aethon-desktop's tool; until it lands this wrapper asks the correct question and says so.
BUILD=$(python3 "$OUT" forge --from-tree "$ROOT/public")
[ -n "$BUILD" ] || { echo "FAIL: the pinned tool printed no build id for $ROOT/public"; exit 1; }
echo "id_def $(python3 "$OUT" forge --current-def 2>/dev/null || echo unknown)"
echo "build $BUILD"
# The other two roles are printed only by --from-roots; the worker roots are walked there with no exclusion
# list, so the server id is unaffected by the disagreement above.
python3 "$OUT" forge --from-roots "$ROOT" 2>/dev/null | awk '/^server /{print} /^deploy /{print} /^tree /{print}'
