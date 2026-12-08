#!/usr/bin/env bash
# Proves, before any real staging, that the ship's staged-vs-gated comparison can still tell one build id
# from another: a copy of the tree carrying the next build id must hash EQUAL to the tree, and a copy with a
# real content change must hash DIFFERENT. The first case is the bug that blocked every deploy for a night
# (version.json carried the new id and was not normalised). The second case is what stops this probe from
# being decoration: if a future change makes both cases agree, the check is no longer checking anything.
#
# The recipe below must stay in step with tree_hash/stage_hash in scripts/ship.sh. It is duplicated on purpose:
# ship.sh runs as a script, so it cannot be sourced, and a probe that imports the thing it is testing can pass
# for the same reason the thing is wrong.
set -u
ROOT=$(cd "$(dirname "$0")/.." && pwd)
PROBE=$(mktemp -d /tmp/forge-hash-probe.XXXXXX) || exit 1
trap 'rm -rf "$PROBE"' EXIT

hash_tree(){ # $1 = base directory holding public/, functions/, wrangler.toml
  { cd "$1" || return 1
    find public functions -type f ! -name sw.js ! -name index.html ! -name version.json -print0 2>/dev/null | sort -z | xargs -0 sha256sum
    sed "s/forge-v[0-9]*/forge-vX/g" public/sw.js | sha256sum
    sed "s/forge-v[0-9]*/forge-vX/g" public/index.html | sha256sum
    sed "s/forge-v[0-9]*/forge-vX/g" public/version.json | sha256sum
    sha256sum wrangler.toml
  } | sha256sum | cut -d" " -f1
}

copy_tree(){ # $1 = destination
  mkdir -p "$1" || return 1
  cp -r "$ROOT/public" "$ROOT/functions" "$ROOT/wrangler.toml" "$1"/ || return 1
}

BASE=$(hash_tree "$ROOT") || { echo "HASH PROBE FAILED: could not hash the tree"; exit 1; }

# case 1: one build id newer, nothing else touched. Must be equal.
A="$PROBE/bump"; copy_tree "$A" || exit 1
for f in public/sw.js public/index.html public/version.json; do
  cur=$(grep -o 'forge-v[0-9]*' "$A/$f" | head -1); [ -n "$cur" ] || { echo "HASH PROBE FAILED: no build id in $f"; exit 1; }
  n=$(( ${cur#forge-v} + 1 ))
  sed -i "s/$cur/forge-v$n/g" "$A/$f" || { echo "HASH PROBE FAILED: could not bump $f"; exit 1; }
done
BUMPED=$(hash_tree "$A") || exit 1
if [ "$BUMPED" != "$BASE" ]; then
  echo "HASH PROBE FAILED: a tree one build id newer hashes differently ($BASE vs $BUMPED)."
  echo "The ship would refuse every deploy. Normalise the id in every file that carries it, in both hashes."
  exit 1
fi

# case 2: a real content change. Must be different, or the comparison proves nothing.
B="$PROBE/real"; copy_tree "$B" || exit 1
printf '\n<!-- probe: real content change -->\n' >> "$B/public/index.html" || exit 1
CHANGED=$(hash_tree "$B") || exit 1
if [ "$CHANGED" = "$BASE" ]; then
  echo "HASH PROBE FAILED: a real content change hashed the same as the tree, so the comparison cannot fail."
  exit 1
fi

echo "HASH PROBE PASSED: build id normalised ($BUMPED), real change detected ($CHANGED)"
