#!/usr/bin/env bash
# Deploy the publish worker with the commit it was built from recorded in it.
#
# One way in. /version answers what this script recorded, so a deployment can be
# compared with HEAD from outside. The vars are derived here, never typed: a deploy
# that records nothing is what made the live worker unknowable.
#
# Exit codes: 0 deployed and verified, 1 refused or failed, 3 cannot deploy (no wrangler).
set -u
cd "$(dirname "$0")/.." || exit 1
TARGET="https://forge-publish.aethongroup.workers.dev"

if [ -n "$(git status --porcelain -- publish/ | head -1)" ]; then
  echo "refused: publish/ has uncommitted changes. Commit them, then deploy that commit."; exit 1
fi
COMMIT=$(git rev-parse --short HEAD) || { echo "refused: not a git checkout."; exit 1; }
# HEAD must exist on the remote, or the commit recorded in the worker names something nobody can fetch.
# This checkout has no configured remote, so read the branch from PUSH_URL (an authenticated URL) when given.
BRANCH=$(git rev-parse --abbrev-ref HEAD)
REMOTE_URL=${PUSH_URL:-https://github.com/aethongroup/forge.git}
REMOTE_SHA=$(git ls-remote "$REMOTE_URL" "refs/heads/$BRANCH" 2>/dev/null | awk '{print $1}')
if [ -z "$REMOTE_SHA" ]; then
  echo "refused: cannot read refs/heads/$BRANCH from $REMOTE_URL, so this run cannot prove HEAD is pushed."
  echo "         Set PUSH_URL to an authenticated URL and run again."; exit 1
fi
if [ "$REMOTE_SHA" != "$(git rev-parse HEAD)" ]; then
  echo "refused: HEAD ($COMMIT) is not the pushed commit ($(echo "$REMOTE_SHA" | cut -c1-7)). Push, then deploy."; exit 1
fi
BUILT=$(date -u +%FT%TZ)
if ! command -v wrangler >/dev/null 2>&1; then
  echo "cannot deploy: wrangler is not installed here, so this run could not measure anything (3)."; exit 3
fi

(cd publish && wrangler deploy --var "BUILD_COMMIT:$COMMIT" --var "BUILD_TIME:$BUILT") || {
  echo "deploy failed: wrangler exited non-zero."; exit 1; }

# Prove what landed: the worker must answer the commit this run recorded.
for i in 1 2 3 4 5; do
  sleep 2
  ANSWER=$(curl -s "$TARGET/version" 2>/dev/null)
  case "$ANSWER" in *"\"commit\":\"$COMMIT\""*) echo "deployed $COMMIT at $BUILT, /version confirms it: $ANSWER"; exit 0;; esac
done
echo "deployed, but /version did not answer $COMMIT within 10s: $ANSWER"; exit 1
