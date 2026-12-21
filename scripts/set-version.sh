#!/bin/bash
# ONE COMMAND TO MOVE THE NUMBER, SO A TREE AT A NEW NUMBER CANNOT LEAVE sw.js AT THE OLD ONE.
#
# Measured twice on 2026-12-21: 1.0.55 and 1.0.56 both moved VERSION and public/version.json by hand, and both
# times the payload cut refused the tree because public/sw.js still carried the previous build's id. The restamp
# lived in the ship path, and a number that moves without shipping leaves the cache name naming a build that no
# longer exists - a whole pack run and a redeploy lost, twice, to the same gap.
#
# So the number and every carrier of the id move together, and the derivation is re-run after them to prove it
# did not move: the cache name is normalised out of the hash, so restamping sw.js and the page meta cannot
# change the id, and this says so out loud rather than trusting it.
#
# Usage: scripts/set-version.sh <version>
# Exit: 0 the tree carries <version> and the id its own bytes derive, 1 a carrier could not be written,
#       3 the derivation could not run.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 3
V="${1:?set-version.sh needs a version, for example 1.0.57}"
case "$V" in
  [0-9]*.[0-9]*.[0-9]*) ;;
  *) echo "REFUSING: '$V' is not a version of the form x.y.z"; exit 1 ;;
esac
BEFORE=$(bash scripts/build-id.sh . 2>/dev/null | awk '/^build /{print $2}')
[ -n "$BEFORE" ] || { echo "COULD-NOT-RUN: the derivation printed no build id before the change"; exit 3; }

printf '%s\n' "$V" > VERSION || { echo "FAIL: VERSION could not be written"; exit 1; }
python3 - "$V" <<'PY' || exit 1
import json, sys
p = 'public/version.json'
d = json.load(open(p))
d['version'] = sys.argv[1]
open(p, 'w').write(json.dumps(d, indent=2) + '\n')
PY

AFTER=$(bash scripts/build-id.sh . 2>/dev/null | awk '/^build /{print $2}')
[ -n "$AFTER" ] || { echo "COULD-NOT-RUN: the derivation printed no build id after the change"; exit 3; }
BARE="${AFTER#forge-}"
# The two carriers of the id in the tree: the service worker's cache name and the page's build meta. The meta is
# written bare because that is what the deploy writes into the copy it serves, and a tree whose meta disagrees
# with the served page is the file the payload cut reports as differing.
sed -i "s|^const C=\"[^\"]*\"|const C=\"forge-$BARE\"|" public/sw.js || { echo "FAIL: public/sw.js could not be stamped"; exit 1; }
sed -i "s|<meta name=\"build\" content=\"[^\"]*\">|<meta name=\"build\" content=\"$BARE\">|" public/index.html || { echo "FAIL: the page's build meta could not be stamped"; exit 1; }

FINAL=$(bash scripts/build-id.sh . 2>/dev/null | awk '/^build /{print $2}')
grep -q "const C=\"forge-$BARE\"" public/sw.js || { echo "FAIL: public/sw.js does not carry forge-$BARE after the stamp"; exit 1; }
grep -q "name=\"build\" content=\"$BARE\"" public/index.html || { echo "FAIL: the page does not carry the bare id $BARE after the stamp"; exit 1; }
echo "version: $V"
echo "id: $BEFORE -> $AFTER after the version moved (the version is part of the hash, so the id moves with it; the restamp below must not move it again)"
if [ "$FINAL" != "$AFTER" ]; then
  echo "FAIL: the derivation answered $AFTER before the restamp and $FINAL after it, so restamping moved the id - the carriers are part of the hash and this tree cannot settle"
  exit 1
fi
echo "tree: VERSION $V, public/version.json $V, public/sw.js forge-$BARE, page meta $BARE, derived $FINAL"
