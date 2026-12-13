#!/usr/bin/env bash
# Proves, before any real staging, that the ship's staged-vs-gated comparison can still tell one build from
# another. It calls the real tree_hash from scripts/hash-lib.sh, the same function ship.sh gates on, so it
# tests the recipe rather than a copy of it.
#
# Three cases, all required:
#   1. a tree one build id newer hashes EQUAL   - the id is normalised everywhere it appears
#   2. a real content change hashes DIFFERENT   - the comparison is not blind
#   3. a change inside version.json that is not the build id hashes DIFFERENT - the file is hashed at all
#   4. a tree that only differs in source_commit hashes EQUAL - the ship writes that field after the gates run
# Case 3 exists because case 1 alone cannot tell a normalised file from an ignored one: dropping version.json
# from the recipe entirely still makes case 1 pass. An excluded file and a normalised file look identical.
set -u
ROOT=$(cd "$(dirname "$0")/.." && pwd)
. "$ROOT/scripts/hash-lib.sh"
PROBE=$(mktemp -d /tmp/forge-hash-probe.XXXXXX) || exit 1
trap 'rm -rf "$PROBE"' EXIT

copy_tree(){ mkdir -p "$1" || return 1; cp -r "$ROOT/public" "$ROOT/functions" "$ROOT/wrangler.toml" "$1"/ || return 1; }

BASE=$(cd "$ROOT" && tree_hash) || { echo "HASH PROBE FAILED: could not hash the tree"; exit 1; }
[ -n "$BASE" ] || { echo "HASH PROBE FAILED: tree_hash returned nothing"; exit 1; }

A="$PROBE/bump"; copy_tree "$A" || exit 1
for f in public/sw.js public/index.html public/version.json; do
  cur=$(grep -o 'forge-v[0-9a-z]*' "$A/$f" | head -1); [ -n "$cur" ] || { echo "HASH PROBE FAILED: no build id in $f"; exit 1; }
  # The id is a hash, not a counter, so this case moves it by text rather than by arithmetic: a derived id
  # has letters in it and $(( )) would refuse it. A different id must still hash equal.
  sed -i "s/$cur/${cur}z/g" "$A/$f" || { echo "HASH PROBE FAILED: could not change $f"; exit 1; }
done
BUMPED=$(cd "$A" && tree_hash) || exit 1
if [ "$BUMPED" != "$BASE" ]; then
  echo "HASH PROBE FAILED (case 1): a tree one build id newer hashes differently ($BASE vs $BUMPED)."
  echo "Every deploy would refuse. Normalise the id in every file that carries it, in hash-lib.sh."
  exit 1
fi

B="$PROBE/real"; copy_tree "$B" || exit 1
printf '\n<!-- probe: real content change -->\n' >> "$B/public/index.html" || exit 1
CHANGED=$(cd "$B" && tree_hash) || exit 1
if [ "$CHANGED" = "$BASE" ]; then
  echo "HASH PROBE FAILED (case 2): a real content change hashed the same as the tree, so the comparison cannot fail."
  exit 1
fi

C="$PROBE/vjson"; copy_tree "$C" || exit 1
python3 - "$C/public/version.json" <<'PY' || exit 1
import json,sys
p=sys.argv[1]; d=json.load(open(p)); d['probe']='not-the-build-id'
json.dump(d,open(p,'w'))
PY
VCHANGED=$(cd "$C" && tree_hash) || exit 1
if [ "$VCHANGED" = "$BASE" ]; then
  echo "HASH PROBE FAILED (case 3): a change inside version.json did not move the hash, so version.json is not"
  echo "being hashed at all. An excluded file and a normalised file look the same to case 1; this is the case"
  echo "that tells them apart. Add it back to the recipe in hash-lib.sh."
  exit 1
fi

D="$PROBE/srcsha"; copy_tree "$D" || exit 1
# sed, not a JSON round-trip: re-serialising the record reformats it, and then this case would measure the
# reformatting rather than the field. Only the value changes here.
sed -i 's/"source_commit"[[:space:]]*:[[:space:]]*"[^"]*"/"source_commit": "0000000000000000000000000000000000000000"/' "$D/public/version.json" || exit 1
grep -q '0000000000000000000000000000000000000000' "$D/public/version.json" || { echo "HASH PROBE FAILED: could not move source_commit in the probe copy"; exit 1; }
SRCSHA=$(cd "$D" && tree_hash) || exit 1
if [ "$SRCSHA" != "$BASE" ]; then
  echo "HASH PROBE FAILED (case 4): a tree that only differs in source_commit hashes differently."
  echo "The ship writes that field after the gates run, so it is a stamp like the id: normalise it in hash-lib.sh,"
  echo "or every ship refuses with 'stamping the id changed the tree hash'."
  exit 1
fi

echo "HASH PROBE PASSED: id normalised ($BUMPED), real change detected ($CHANGED), version.json hashed ($VCHANGED), source_commit normalised ($SRCSHA)"
