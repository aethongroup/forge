#!/usr/bin/env bash
# Write a deploy into docs/DEPLOYS.md, from the facts the deploy already has.
#
# Why a script and not a person: the file said 1.0.30 while the site served 1.0.34, so it could not be
# used to answer the only question it exists for - what is live, and when did it get there. A record
# typed afterwards is a record that gets typed wrong, or not at all, on the night two deploys happen.
#
# What it refuses, and why:
#   * no --build or no --version  - an entry that cannot say what was deployed is worse than no entry
#   * a file that does not exist   - this is not the file it thinks it is
#   * a second entry for one build - a build is one deploy; a duplicate makes the file's newest-first
#                                   reading wrong, and re-running a deploy of the same payload is normal
#
# Exit: 0 recorded, or already recorded (both are the good end, and the message says which)
#       3 could not record, and says why. A deploy that cannot be recorded must say so out loud.
#
# Usage:
#   scripts/record-deploy.sh --file docs/DEPLOYS.md --tag forge-payload-v1.0.37 \
#     --version 1.0.37 --build forge-vf17b3cd --commit <sha> --readback 'live: build ...' \
#     [--deploy-url https://<hash>.aethonforge.pages.dev]
set -uo pipefail

FILE=""; TAG=""; VERSION=""; BUILD=""; COMMIT=""; READBACK=""; URL=""; NOTE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --file) FILE=${2:-}; shift 2 ;;
    --tag) TAG=${2:-}; shift 2 ;;
    --version) VERSION=${2:-}; shift 2 ;;
    --build) BUILD=${2:-}; shift 2 ;;
    --commit) COMMIT=${2:-}; shift 2 ;;
    --readback) READBACK=${2:-}; shift 2 ;;
    --deploy-url) URL=${2:-}; shift 2 ;;
    --note) NOTE=${2:-}; shift 2 ;;
    *) echo "CANNOT RECORD: unknown argument $1"; exit 3 ;;
  esac
done

cannot() { echo "CANNOT RECORD: $*"; exit 3; }

[ -n "$BUILD" ] || cannot "no --build, so the entry could not say what was deployed"
[ -n "$VERSION" ] || cannot "no --version, so the entry could not say what was deployed"
[ -n "$FILE" ] || cannot "no --file, so there is nowhere to write"
[ -f "$FILE" ] || cannot "$FILE does not exist, so this is not the record file"

# One build, one entry. Re-deploying the same payload is normal (a retry after an upload fault), and it
# must not append a second line that makes the newest entry ambiguous.
if grep -qF -- "build $BUILD" "$FILE"; then
  echo "ALREADY RECORDED: $FILE already has an entry for build $BUILD; nothing was added."
  exit 0
fi

DATE=$(date -u +%Y-%m-%d)
ENTRY="## $DATE - version $VERSION, build $BUILD

- Payload: \`$TAG\`, cut by CI.
- Deployed from commit \`${COMMIT:0:12}\` by \`scripts/deploy-from-payload.sh --tag $TAG\`.
- Read-back: \`$READBACK\`
"
if [ -n "$URL" ]; then
  ENTRY="$ENTRY- Deployment URL: $URL
"
fi
if [ -n "$NOTE" ]; then
  ENTRY="$ENTRY- Note: $NOTE
"
fi
ENTRY="$ENTRY
"

MARKER='## What this order replaced'
if grep -qF -- "$MARKER" "$FILE"; then
  # In date order, after the entries already there and above the section that explains the order.
  awk -v marker="$MARKER" -v entry="$ENTRY" '
    !done && index($0, marker) == 1 { printf "%s", entry; done = 1 }
    { print }
  ' "$FILE" > "$FILE.tmp" && mv "$FILE.tmp" "$FILE"
else
  printf '%s' "$ENTRY" >> "$FILE"
fi

if ! grep -qF -- "build $BUILD" "$FILE"; then
  cannot "the entry for build $BUILD is not in $FILE after writing it, so the write did not take"
fi
echo "RECORDED: $FILE now has an entry for build $BUILD, version $VERSION."
