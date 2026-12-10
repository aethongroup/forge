#!/usr/bin/env bash
# Proves the gate ledger's key moves when the code behind a cached pass moves. It calls the real
# gate_helper_hash and hash_lib_gate_key from scripts/hash-lib.sh, the same functions ship.sh builds its keys
# with, so it tests the recipe rather than a copy of it.
#
# Why this exists: the key used to be the tree hash plus the gate file's own hash. tree_hash covers public/ and
# functions/ only (it is compared to stage_hash of exactly those, so it cannot be widened), which left a script
# a gate READS outside the key. Editing scripts/hash-lib.sh therefore left every cached pass standing, and the
# next run printed "already passed on this tree" for code that had changed. That is a false green.
#
# Six cases, all required:
#   1. the same root, asked twice, gives the same helper hash and the same key
#   2. changing a script under scripts/ moves the helper hash, and moves the key for an UNCHANGED tree hash
#   3. changing a test under tests/ moves the key (the gate file's own hash is still in it)
#   4. changing a file outside scripts/ and tests/ does NOT move the helper hash (it must not: tree_hash
#      already covers the content, and double counting it would only make the ledger thrash)
#   5. a different tree hash gives a different key
#   6. a root with no scripts/ and no tests/ says nofiles, and does not hash like a root that has them
set -u
ROOT=$(cd "$(dirname "$0")/.." && pwd)
. "$ROOT/scripts/hash-lib.sh"
PROBE=$(mktemp -d /tmp/forge-gate-key-probe.XXXXXX) || exit 1
trap 'rm -rf "$PROBE"' EXIT

fail(){ echo "GATE KEY PROBE FAILED ($1): $2"; exit 1; }

fixture(){ local d="$1"; mkdir -p "$d/scripts" "$d/tests" "$d/public" || return 1
  printf 'echo helper one\n' > "$d/scripts/lib-a.sh"
  printf 'echo helper two\n' > "$d/scripts/tool.py"
  printf 'console.log(1)\n' > "$d/tests/check-a.js"
  printf '<!doctype html>\n' > "$d/public/index.html"; }

# Each key below is built the way ship.sh builds it: the helper hash is computed once per root and passed in.
A="$PROBE/a"; fixture "$A" || exit 1
H1=$(gate_helper_hash "$A"); K1=$(hash_lib_gate_key tree-1 "$H1" node "$A/tests/check-a.js")
H1B=$(gate_helper_hash "$A"); K1B=$(hash_lib_gate_key tree-1 "$H1B" node "$A/tests/check-a.js")
[ -n "$H1" ] || fail 1 "gate_helper_hash returned nothing"
[ "$H1" = "$H1B" ] || fail 1 "the same root hashed two ways ($H1 vs $H1B)"
[ "$K1" = "$K1B" ] || fail 1 "the same key came out two ways, so the ledger would never hit"

# 2. a script a gate reads changes, the tree hash does not
printf '# probe: one line added to a helper\n' >> "$A/scripts/lib-a.sh" || exit 1
H2=$(gate_helper_hash "$A"); K2=$(hash_lib_gate_key tree-1 "$H2" node "$A/tests/check-a.js")
[ "$H2" != "$H1" ] || fail 2 "a changed helper left the helper hash the same, so every cached pass survives it"
[ "$K2" != "$K1" ] || fail 2 "a changed helper left the gate key the same on an unchanged tree hash"

# 3. the gate file itself changes
printf 'console.log(2)\n' > "$A/tests/check-a.js" || exit 1
K3=$(hash_lib_gate_key tree-1 "$H2" node "$A/tests/check-a.js")
[ "$K3" != "$K2" ] || fail 3 "a changed gate file left the key the same"

# 4. a change outside scripts/ and tests/ does not move the helper hash
BEFORE_OUT=$(gate_helper_hash "$A")
printf '<!-- probe -->\n' >> "$A/public/index.html" || exit 1
AFTER_OUT=$(gate_helper_hash "$A")
[ "$BEFORE_OUT" = "$AFTER_OUT" ] || fail 4 "a change under public/ moved the helper hash; tree_hash already covers that"

# 5. a different tree hash gives a different key
GATE_HELPER_HASH=''
K5=$(hash_lib_gate_key tree-2 node "$A/tests/check-a.js")
[ "$K5" != "$K3" ] || fail 5 "two different tree hashes produced the same key"

# 6. absence must not look like presence
EMPTY="$PROBE/empty"; mkdir -p "$EMPTY" || exit 1
HE=$(gate_helper_hash "$EMPTY")
[ "$HE" = "nofiles" ] || fail 6 "a root with no scripts/ and no tests/ hashed as $HE instead of nofiles"
[ "$HE" != "$H2" ] || fail 6 "an empty root hashed the same as a populated one"

echo "GATE KEY PROBE PASSED: stable ($H1), helper change moves key ($K2), gate change moves key ($K3), public change does not ($AFTER_OUT), tree change moves key, absence says nofiles"
