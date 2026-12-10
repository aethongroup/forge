#!/bin/bash
# Deploy guard gate: the function that decides whether a deployment may name a commit must refuse every tree
# it cannot name, and it must be proved with the guard's own text from scripts/ship.sh rather than a copy.
#
# Why this exists: v151 and v156 both went out with --commit-dirty=true and no --commit-hash, so Pages recorded
# no commit for either and neither page could be rebuilt from the deployment record. The guard is what stops
# that recurring, so it is the thing that gets tested.
#
# Four cases, each in a scratch repo with a bare remote:
#   1 clean and pushed        -> allows it, and prints the commit it would name
#   2 public/ dirty           -> refuses (what would be uploaded is not a commit)
#   3 the remote is unpushable-> refuses (it would name a commit nobody can fetch)
#   4 not a git checkout      -> refuses (it cannot name a commit at all)
#   5 PUSH_URL unreachable    -> refuses (it would name a commit nobody can fetch)
#
# The cases run with PUSH_URL unset. The guard prefers PUSH_URL when it is set, which is right in the pipeline
# and wrong here: run inside a ship with PUSH_URL=https://github.com/... exported, row 1 pushed at github,
# found no credentials and reported FAIL on a guard that was working. A gate whose verdict depends on the
# environment it is called from is not a gate; row 5 covers the PUSH_URL path on purpose.
# Exit 0 pass, 1 fail, 78 cannot run.
set -u
ROOT=$(cd "$(dirname "$0")/.." && pwd)
SHIP=$ROOT/scripts/ship.sh
[ -f "$SHIP" ] || { echo "NOT RUN: no scripts/ship.sh"; exit 78; }
GUARD=$(sed -n '/^deploy_guard(){/,/^}/p' "$SHIP")
[ -n "$GUARD" ] || { echo "NOT RUN: scripts/ship.sh has no deploy_guard() to test"; exit 78; }
echo "guard source: $SHIP, $(printf '%s\n' "$GUARD" | wc -l) lines taken from the file itself"

eval "$GUARD" || { echo "NOT RUN: the guard text did not load"; exit 78; }
NEW=forge-vPROOF
fails=0
ok(){ echo "ok   $*"; }
bad(){ echo "FAIL $*"; fails=$((fails+1)); }

D=$(mktemp -d); R=$(mktemp -d)
cleanup(){ rm -rf "$D" "$R" "$R.gone"; }
trap cleanup EXIT
git init -q --bare "$R"
mkdir -p "$D/public"
printf 'x\n' > "$D/public/version.json"; printf 'y\n' > "$D/public/index.html"
printf 'z\n' > "$D/public/sw.js"; printf 'a\n' > "$D/public/other.txt"
( cd "$D" && git init -q . && git -c user.name=t -c user.email=t@t add -A \
  && git -c user.name=t -c user.email=t@t commit -qm one && git remote add origin "$R" && git push -q origin HEAD:main 2>/dev/null ) \
  || { echo "NOT RUN: could not build the scratch repo"; exit 78; }

cd "$D" || exit 78
out=$(unset PUSH_URL; GITHUB_ACTIONS=1 deploy_guard 2>&1); rc=$?
case "$rc:$out" in
  0:*"which is"*"on the remote") ok "clean and pushed: allowed, and it named the commit ($(printf '%s' "$out" | tail -1 | cut -c1-60))";;
  *) bad "clean and pushed should have been allowed: exit $rc, $out";;
esac

printf 'changed\n' >> public/other.txt
out=$(unset PUSH_URL; GITHUB_ACTIONS=1 deploy_guard 2>&1); rc=$?
case "$rc:$out" in
  1:*"carry uncommitted changes"*) ok "public/ dirty: refused";;
  *) bad "a dirty public/ should have been refused: exit $rc, $out";;
esac
git checkout -q public/other.txt

mv "$R" "$R.gone"
out=$(unset PUSH_URL; GITHUB_ACTIONS=1 deploy_guard 2>&1); rc=$?
case "$rc:$out" in
  1:*"could not push"*) ok "unpushable remote: refused";;
  *) bad "an unpushable remote should have been refused: exit $rc, $out";;
esac
mv "$R.gone" "$R"

out=$(PUSH_URL=https://github.invalid/aethongroup/forge.git GITHUB_ACTIONS=1 deploy_guard 2>&1); rc=$?
case "$rc:$out" in
  1:*"could not push"*) ok "PUSH_URL pointing at nothing: refused";;
  *) bad "a PUSH_URL nobody can push to should have been refused: exit $rc, $out";;
esac

cd /tmp || exit 78
out=$(unset PUSH_URL; deploy_guard 2>&1); rc=$?
case "$rc:$out" in
  1:*"not a git checkout"*) ok "not a git checkout: refused";;
  *) bad "a non-git directory should have been refused: exit $rc, $out";;
esac

echo "$((5-fails)) of 5 rows passed"
[ "$fails" = 0 ] || exit 1
echo "DEPLOY GUARD CHECKS PASSED"
