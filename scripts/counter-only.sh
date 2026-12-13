#!/usr/bin/env bash
# Is the counter the ONLY thing this tree changes?
#
# A ship that always increments turns every deploy into a version whose only difference is its own number,
# and after a few of those the number stops saying anything about what is live. So the ship refuses to deploy
# when nothing has changed.
#
# It used to answer that from git alone: if the last commit's subject was "build: ..." and nothing under
# public/ or functions/ was dirty, it said "only the counter" and refused. That is wrong in one direction that
# matters. The deploy guard commits BEFORE the upload, on purpose, so the deployment can name a commit - which
# means a ship killed between the commit and the upload leaves a deploy commit whose content never reached the
# host. The next run then read that commit, concluded there was nothing to ship, and refused forever: a page
# that is not live, reported as a page that needs no deploying. It happened on 10 Dec with forge-v6cec560.
#
# So the question is answered from the host, not from the history: the tree is hashed the way the ship hashes
# it, the live site serves an id, and those two are the same thing only when the content is the same content.
# The hash is derived here rather than read out of sw.js, because the literal in sw.js is the LAST deploy's id,
# not the id of these bytes: reading it made every ship after a content change refuse itself as "already live".
# The git check stays as a second signal (uncommitted changes under the shipped tree are always a real change).
#
# Exit codes: 0 = what is here is already live, 1 = there is something to ship, 78 = cannot tell (no git, or the
# live id could not be read). The ship treats 78 as "carry on": refusing because the host did not answer would
# block every ship during an outage.
set -uo pipefail
# The id tool is resolved before the cd, so the guard does not stop guarding when it is called by a
# relative path with a tree argument: that resolved $0 against the tree instead of the repo and the
# guard answered "cannot tell", which the ship carries on past.
IDTOOL="$(cd "$(dirname "$0")" && pwd)/build-id.sh"
cd "${1:-.}" 2>/dev/null || exit 78
LIVE_SW=${LIVE_SW:-https://aethonforge.pages.dev/sw.js}
[ -f "$IDTOOL" ] || { echo "cannot tell: $IDTOOL is missing, so the tree cannot be hashed"; exit 78; }
TREE_ID=$(bash "$IDTOOL" "$(pwd)" 2>/dev/null | awk '/^build /{print "forge-"$2}')
[ ${#TREE_ID} -eq 14 ] || { echo "cannot tell: the tree could not be hashed"; exit 78; }
LIVE_ID=$(curl -sf --max-time 10 "$LIVE_SW" 2>/dev/null | grep -o 'forge-v[0-9a-z]*' | head -1 || true)
[ -n "$LIVE_ID" ] || { echo "cannot tell: the live sw.js did not answer, so this cannot say whether the tree is already live"; exit 78; }
if [ "$TREE_ID" != "$LIVE_ID" ]; then
  echo "the tree carries $TREE_ID and live serves $LIVE_ID, so this tree is not what is live"
  exit 1
fi
# The id is derived from the tree with version.json normalised, because build, server and source_commit move on
# every ship. So a change to the record's version alone is invisible to the comparison above. The version is not
# normalised content: two readers consume it - the payload comparison and the app's own footer - so a version
# that differs from live is something to ship. Same judgement as the id guard in ship.sh, for the same reason.
TREE_VER=$(node -e 'try{const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write(j.version==null?"":String(j.version))}catch(e){process.stdout.write("")}' public/version.json 2>/dev/null || true)
LIVE_REC=$(curl -sf --max-time 10 https://aethonforge.pages.dev/version.json 2>/dev/null || true)
if [ -z "$LIVE_REC" ]; then
  echo "cannot tell: the live record did not answer, so this cannot say whether the version is new"
  exit 78
fi
LIVE_VER=$(printf '%s' "$LIVE_REC" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);process.stdout.write(j.version==null?"":String(j.version))}catch(e){process.stdout.write("")}})' 2>/dev/null || true)
if [ -n "$TREE_VER" ] && [ "$TREE_VER" != "$LIVE_VER" ]; then
  echo "the record's version differs: tree ${TREE_VER}, live ${LIVE_VER:-none}, so there is something to ship"
  exit 1
fi
if git rev-parse --git-dir >/dev/null 2>&1; then
  DIRTY=$(git status --porcelain -- public functions 2>/dev/null | grep -v -E 'public/(sw\.js|index\.html|version\.json)$' || true)
  [ -n "$DIRTY" ] && { echo "uncommitted changes under the shipped tree"; exit 1; }
fi
echo "the tree carries $TREE_ID and live serves $LIVE_ID: nothing here is new"
exit 0
