#!/bin/bash
# Does the tree carry the id its own bytes derive?
#
# The defect this exists for: 93352dc was pushed carrying forge-vd387304 while its bytes derived v90b66e5,
# and nothing on the push path noticed. The restamp happens at ship time (scripts/ship.sh writes it after the
# gates), so any commit that touches public/ and is pushed without shipping leaves the tree naming a build it
# is not. The payload cut refused it hours later; a deploy of it would have refused at its first step. A guard
# that only runs at the end of one path is not a guard on the other paths that can write.
#
# Three carriers must agree with one derivation: public/sw.js (const C), the meta build in public/index.html,
# and public/version.json. The id is never typed here - it comes from scripts/build-id.sh, which fetches the
# fleet tool at a pinned commit.
#
# Usage: scripts/check-id-stamp.sh [--root DIR] [--self-test]
# Exit:  0 all three carriers carry the derived id
#        1 a carrier disagrees, or the derivation could not run (named)
#        3 the tree could not be measured at all (no carriers, no derivation script)
#        2 bad argument
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
SELF=0
while [ $# -gt 0 ]; do
  case "$1" in
    --root) ROOT=$(cd "$2" && pwd) || { echo "COULD NOT MEASURE: no tree at $2"; exit 3; }; shift 2;;
    --self-test) SELF=1; shift;;
    *) echo "usage: check-id-stamp.sh [--root DIR] [--self-test]" >&2; exit 2;;
  esac
done

# read_carriers <root> -> prints "sw <id>", "meta <id>", "record <id>", "absent <name>" lines
read_carriers(){
  local r="$1" v
  v=$(sed -n 's/^const C="\([^"]*\)".*/\1/p' "$r/public/sw.js" 2>/dev/null | head -1)
  [ -n "$v" ] && echo "sw $v" || echo "absent public/sw.js"
  v=$(grep -o '<meta name="build" content="[^"]*">' "$r/public/index.html" 2>/dev/null | head -1 | sed 's/.*content="\([^"]*\)".*/\1/')
  [ -n "$v" ] && echo "meta $v" || echo "absent meta build in public/index.html"
  v=$(sed -n 's/^ *"build": *"\([^"]*\)".*/\1/p' "$r/public/version.json" 2>/dev/null | head -1)
  [ -n "$v" ] && echo "record $v" || echo "absent build in public/version.json"
}

compare(){ # compare <want>, carrier lines on stdin
  local want="$1"
  local bad=0 line k v
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    k=${line%% *}; v=${line#* }
    if [ "$k" = "absent" ]; then
      echo "FAIL: $v - the carrier is missing, so nothing here says which build this tree is"; bad=1; continue
    fi
    # ONE ID, TWO SPELLINGS. The derivation prints the prefixed form (forge-v...), sw.js carries it
    # that way, and the meta and the record carry the bare id - which is what the live site serves and
    # what the site's own readers (the payload comparison, the feed's surface document) compare against.
    # Measured 2026-12-21: a restamp that wrote the prefixed form into all three carriers passed this
    # check and then refused at the payload cut, because the tree's index.html no longer matched the
    # page the site serves. The prefix is normalised on both sides, so either spelling agrees with the
    # derivation and a genuinely different id still differs.
    nv=${v#forge-}; nw=${want#forge-}
    if [ "$nv" = "$nw" ]; then echo "  ok    $k carries $v"
    else echo "  FAIL  $k carries $v, the tree derives $want"; bad=1; fi
  done
  return $bad
}

if [ "$SELF" = "1" ]; then
  # The comparison is what this proves: each carrier, one at a time, carrying the wrong id. The derivation is
  # proved by the real run - a fixture cannot prove the tool, and pretending otherwise would be the same
  # "green on what it never inspected" this check exists to catch.
  T=$(mktemp -d); mkdir -p "$T/public"; fails=0; total=0
  write_tree(){ # write_tree <sw-id> <meta-id> <record-id>
    printf 'const C="%s";\n' "$1" > "$T/public/sw.js"
    printf '<meta name="build" content="%s">\n' "$2" > "$T/public/index.html"
    printf '{\n  "build": "%s"\n}\n' "$3" > "$T/public/version.json"
  }
  case_run(){ # case_run <label> <expect-rc> <sw> <meta> <record>
    total=$((total+1)); write_tree "$3" "$4" "$5"
    out=$(read_carriers "$T" | compare "forge-v1111111"); rc=$?
    if [ "$rc" = "$2" ]; then echo "PASS self-test: $1"; else fails=$((fails+1)); echo "FAIL self-test: $1 (rc $rc, wanted $2)"; echo "$out" | sed 's/^/    /'; fi
  }
  case_run "a tree whose three carriers agree passes" 0 forge-v1111111 forge-v1111111 forge-v1111111
  case_run "a stale sw.js fails" 1 forge-v2222222 forge-v1111111 forge-v1111111
  case_run "a stale meta build fails" 1 forge-v1111111 forge-v2222222 forge-v1111111
  case_run "a stale version record fails" 1 forge-v1111111 forge-v1111111 forge-v2222222
  case_run "the bare spelling agrees with the prefixed derivation" 0 forge-v1111111 v1111111 v1111111
  case_run "the control: the same fixture passes when nothing is stale" 0 forge-v1111111 forge-v1111111 forge-v1111111
  rm -rf "$T"
  if [ "$fails" != "0" ]; then echo "self-test: $fails of $total cases FAILED"; exit 1; fi
  echo "self-test: $total cases, each carrier told apart from the others"; exit 0
fi

[ -f "$ROOT/scripts/build-id.sh" ] || { echo "COULD NOT MEASURE: no scripts/build-id.sh under $ROOT, so there is no derivation to compare against"; exit 3; }
[ -f "$ROOT/public/sw.js" ] && [ -f "$ROOT/public/index.html" ] && [ -f "$ROOT/public/version.json" ] \
  || { echo "COULD NOT MEASURE: $ROOT/public is missing one of sw.js, index.html, version.json"; exit 3; }
DERIVED=$(bash "$ROOT/scripts/build-id.sh" "$ROOT" 2>&1 | awk '/^build /{print "forge-"$2}')
[ -n "$DERIVED" ] || { echo "COULD NOT MEASURE: scripts/build-id.sh printed no build id for $ROOT"; exit 1; }
echo "derived: $DERIVED"
LINES=$(read_carriers "$ROOT")
echo "$LINES" | sed 's/^/  carrier: /'
if printf '%s\n' "$LINES" | compare "$DERIVED"; then
  echo "id stamp: the three carriers agree with the tree's own derivation"
  exit 0
fi
echo "FAIL: this tree names a build it is not. Restamp with scripts/ship.sh's own path (or the three carriers"
echo "      written from scripts/build-id.sh's output) and commit; do not edit one carrier by hand."
exit 1
