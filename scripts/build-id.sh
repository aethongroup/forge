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
PIN=c0e0e951
TOKEN=${GITHUB_TOKEN:-$(cat /home/sandbox/.vault/github-pat-aethon-ci-agent-b4ca71/password 2>/dev/null)}
DIR=/tmp/forge-build-id-$PIN
OUT=$DIR/build-id.py
mkdir -p "$DIR"
if [ ! -s "$OUT" ] || [ ! -s "$DIR/products.json" ]; then
  [ -n "$TOKEN" ] || { echo "FAIL: no token to read the pinned tool at $PIN, so the id cannot be derived"; exit 1; }
  curl -fsSL -H "authorization: token $TOKEN" -H 'accept: application/vnd.github.raw' \
    "https://api.github.com/repos/aethongroup/aethon-desktop/contents/tools/release/build-id.py?ref=$PIN" -o "$OUT" \
    || { echo "FAIL: could not fetch build-id.py at $PIN"; exit 1; }
  # products.json travels with it: the tool reads each product's declared roles from the file beside itself,
  # and a tool fetched without it has no definitions and refuses every product.
  curl -fsSL -H "authorization: token $TOKEN" -H 'accept: application/vnd.github.raw' \
    "https://api.github.com/repos/aethongroup/aethon-desktop/contents/tools/release/products.json?ref=$PIN" -o "$DIR/products.json" \
    || { echo "FAIL: could not fetch products.json at $PIN"; exit 1; }
  python3 -c "import ast,sys;ast.parse(open('$OUT').read())" || { echo "FAIL: the fetched build-id.py does not parse"; exit 1; }
  grep -q "from-roots" "$OUT" || { echo "FAIL: the pinned build-id.py has no --from-roots, so it predates the roles split"; exit 1; }
fi
python3 "$OUT" forge --from-roots "${1:-.}"
