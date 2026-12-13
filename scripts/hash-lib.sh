#!/usr/bin/env bash
# The gate stamp hash, and nothing else. This file used to call tree_hash "the build id"; it does not any
# more, because a second derivation of the id is how the same bytes came to have two ids at once. The id is
# derived by build-id.py at a pinned commit (scripts/build-id.sh); what is here only tells the gates whether
# the tree changed under them. ship.sh gates on these numbers and
# scripts/check-hash-probe.sh proves they can still tell one build from another, so both call these
# functions instead of each carrying a copy. A probe that tests a copy tests the copy.
#
# Two things the ship rewrites between gating and staging are normalised out of every file that carries
# them: the build id (sw.js, index.html, version.json) and the source commit it records in version.json.
# source_commit joined that list when the ship started naming the commit it built from - it is a stamp about
# the tree, written after the gates ran, exactly like the id. Everything else in the record stays content:
# a changed product, version, server or id_def still moves the hash, which is what check-hash-probe.sh proves. Leave one of them out and the staged tree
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
  sed -e "s/forge-v[0-9a-z]*/forge-vX/g" -e "s/\"deploy\"[[:space:]]*:[[:space:]]*\"[^\"]*\"/\"deploy\":\"vID\"/" -e "s/\"source_commit\"[[:space:]]*:[[:space:]]*\"[^\"]*\"/\"source_commit\":\"vSHA\"/" public/version.json | sha256sum; sha256sum wrangler.toml; } | sha256sum | cut -d" " -f1; }

# The ledger key, and the second hash it needs. tree_hash covers public/ and functions/ only, because
# ship.sh compares it to stage_hash of exactly those before it uploads anything, so it cannot be widened.
# That left a hole: a cached pass was keyed on the tree hash and the gate file's own hash, and nothing else,
# so changing a script a gate READS (this file, scripts/build-id.sh, any shared lib) left every cached pass
# standing and the next run printed "already passed on this tree" for code that had moved underneath it.
# gate_helper_hash is a hash of scripts/ and tests/ alone, used in the ledger key and nowhere else. The stage
# comparison keeps comparing what it always compared.
gate_helper_hash(){ local root=${1:-.} n out
  # No files is a different answer from "a hash of nothing": sha256 of no input is a real, stable hash, so a
  # root that has no scripts or tests would otherwise key the same as an empty one and look populated.
  n=$(find "$root/scripts" "$root/tests" -type f \
        \( -name '*.sh' -o -name '*.js' -o -name '*.mjs' -o -name '*.cjs' -o -name '*.py' -o -name '*.json' \) 2>/dev/null | wc -l)
  [ "${n:-0}" -gt 0 ] || { printf 'nofiles'; return 0; }
  out=$( { find "$root/scripts" "$root/tests" -type f \
             \( -name '*.sh' -o -name '*.js' -o -name '*.mjs' -o -name '*.cjs' -o -name '*.py' -o -name '*.json' \) \
             -print0 2>/dev/null | sort -z | xargs -0 -r sha256sum; } | sha256sum | cut -d' ' -f1 )
  printf '%s' "$out"; }
# The key carries the gate file's own hash too: editing a test would otherwise leave its old pass standing. A
# changed gate is not the gate that passed. And it carries the helper hash, so a changed helper is not either.
# Both are passed in rather than looked up here: the helper hash is computed once per run by ship.sh, so the
# key cannot quietly memoise a hash of some other directory than the one the run is about.
# The gate file is matched anywhere in the command line, relative or absolute: a gate invoked by absolute path
# used to key as "nofile" and lose the protection its own hash gives it.
hash_lib_gate_key(){ local tree=$1 helper=$2; shift 2
  local f h
  f=$(printf '%s' "$*" | awk '{for(i=1;i<=NF;i++) if($i ~ /(^|\/)tests\//){print $i; exit}}')
  h=$( [ -n "$f" ] && sha256sum "$f" 2>/dev/null | cut -d' ' -f1 )
  printf '%s | %s | %s | %s' "$tree" "$*" "${h:-nofile}" "${helper:-nohash}"; }

stage_hash(){ { cd "$STAGE" && find public functions -type f ! -name sw.js ! -name index.html ! -name version.json -print0 2>/dev/null | sort -z | xargs -0 sha256sum;
  sed "s/forge-v[0-9a-z]*/forge-vX/g" public/sw.js | sha256sum
  sed "s/forge-v[0-9a-z]*/forge-vX/g" public/index.html | sha256sum
  sed -e "s/forge-v[0-9a-z]*/forge-vX/g" -e "s/\"deploy\"[[:space:]]*:[[:space:]]*\"[^\"]*\"/\"deploy\":\"vID\"/" -e "s/\"source_commit\"[[:space:]]*:[[:space:]]*\"[^\"]*\"/\"source_commit\":\"vSHA\"/" public/version.json | sha256sum; sha256sum wrangler.toml; } | sha256sum | cut -d" " -f1; }
