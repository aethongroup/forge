#!/usr/bin/env bash
# Is the counter the ONLY thing this tree changes?
#
# A ship that always increments turns every deploy into a version whose only difference is its own
# number, and after a few of those the number stops saying anything about what is live. This answers one
# question, and the ship refuses to deploy when the answer is yes: if nothing under public/ or functions/
# has changed since the last deploy commit except the three files that carry the build id, there is
# nothing to ship.
#
# Exit codes: 0 = only the counter differs, 1 = real changes are present, 78 = cannot tell (no git, or no
# deploy commit to compare against). The ship treats 78 as "carry on": refusing to deploy because the
# history is unfamiliar would block every first ship from a fresh checkout.
set -uo pipefail
cd "${1:-.}" 2>/dev/null || exit 78
git rev-parse --git-dir >/dev/null 2>&1 || exit 78
SUBJ=$(git log -1 --format=%s 2>/dev/null || true)
case "$SUBJ" in
  build:\ *) : ;;                 # the last commit was a deploy: its tree is what is serving
  *) exit 1 ;;                    # a normal commit: there is something to ship
esac
# Anything dirty under the shipped tree, other than the three files that carry the id, is a real change.
DIRTY=$(git status --porcelain -- public functions 2>/dev/null \
  | grep -v -E 'public/(sw\.js|index\.html|version\.json)$' || true)
[ -n "$DIRTY" ] && exit 1
exit 0
