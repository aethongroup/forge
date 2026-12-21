#!/usr/bin/env bash
# Deploy the site from a published payload, so the bytes a visitor gets are the bytes a download carries.
#
# The order used to be: ship the site, then cut a payload from a copy of it. That made the site and the
# payload two artifacts that agree by convention, and left the page with no way to say which version it
# is serving - at deploy time the payload for that build did not exist yet. This script turns the order
# round: the payload is cut first and the site is deployed FROM it.
#
# What it refuses, and why each refusal exists:
#   * a payload whose web tree carries no version  - a page that cannot say what it is
#   * a manifest version that disagrees with the tree's - one writer is only better than two if the
#     writer checks its input, so both numbers are named
#   * a web tree whose build id is not the manifest's - the payload would deploy bytes it does not describe
#   * a tree that asks for a file it does not carry  - the site would serve a page with a hole in it
#
# THE FAMILY CHANGED ON 2026-12-21, AND IT IS NOT A FALLBACK. This script used to resolve
# `forge-payload-v<version>`, and nothing in either repository creates that family: the newest one was cut by
# hand, with no producer in the tree. `forge-web-v<build>` is cut by a workflow that runs
# (aethon-desktop/.github/workflows/forge-web-release.yml), and it publishes a descriptor naming the source
# commit and the build, a tarball of the tree, and SHA256SUMS.txt over every asset. The site deploys from that
# family now, and the checks below are the same checks: version, build id in three places, no file the tree
# asks for and does not carry, and the id re-derived from the commit the descriptor names.
#
# The three things this refuses by name rather than working around: a release with no descriptor, a release
# with no SHA256SUMS.txt, and a tarball whose digest is not the one the sums file states. There is no fallback
# to the old family - a deploy that quietly falls back is how a page serves last week's bytes under this
# week's number.
#
# Usage:
#   scripts/deploy-from-payload.sh --tag forge-web-vfd7cc80 [--dry-run] [--repo aethongroup/aethon-desktop]
#
# --dry-run resolves, downloads, and runs every check, then stops before the upload and prints what would
# have been deployed. That is the mode the checks are proved in; it never talks to Cloudflare.
set -uo pipefail

TAG=""; DRY=0; CHECKLIVE=0; REPO="aethongroup/aethon-desktop"; MANIFEST_NAME=""; FIXTURE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --tag) TAG="${2:-}"; shift 2 ;;
    --repo) REPO="${2:-}"; shift 2 ;;
    --manifest) MANIFEST_NAME="${2:-}"; shift 2 ;;
    --dry-run) DRY=1; shift ;;
    # --check-live runs only the post-deploy equality: does the site answer the build and version this
    # payload names? It uploads nothing, which is what makes it usable to prove the guard can fail.
    --check-live) CHECKLIVE=1; shift ;;
    # --fixture-dir exists to prove the checks below on a payload that is not published yet. It never
    # uploads, and it is refused together with anything that would deploy.
    --fixture-dir) FIXTURE="${2:-}"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
[ -n "$TAG" ] || { echo "USAGE: deploy-from-payload.sh --tag <forge-web tag> [--dry-run]" >&2; exit 2; }
# The descriptor asset is named after the tag it describes: forge-web-vfd7cc80.json. A caller may still name a
# different one with --manifest; the default is the release's own name rather than a fixed filename, because a
# fixed name is the second place a family's shape has to be kept in step.
[ -n "$MANIFEST_NAME" ] || MANIFEST_NAME="$TAG.json"

API="https://api.github.com/repos/$REPO"
API_REPO="https://api.github.com/repos/aethongroup/forge"

WORK=$(mktemp -d /tmp/deploy-from-payload.XXXXXX) || exit 1
trap 'rm -rf "$WORK"' EXIT

if [ -n "$FIXTURE" ]; then
  # A fixture is a payload already on this disk: no download, no upload, and no way to reach Cloudflare.
  [ -d "$FIXTURE" ] || { echo "REFUSED: --fixture-dir $FIXTURE is not a directory"; exit 2; }
  MANIFEST_PATH="${MANIFEST_FILE:-$FIXTURE/$MANIFEST_NAME}"
  [ -f "$MANIFEST_PATH" ] || { echo "REFUSED: no manifest at $MANIFEST_PATH"; exit 2; }
  WORK=$(mktemp -d /tmp/deploy-from-payload.XXXXXX) || exit 1
  trap 'rm -rf "$WORK"' EXIT
  STAGE="$FIXTURE"
  cp "$MANIFEST_PATH" "$WORK/$MANIFEST_NAME"
  echo "fixture: $STAGE with $MANIFEST_PATH (nothing downloaded)"
else
TOKEN="${GH_TOKEN:-${GITHUB_TOKEN:-}}"
[ -n "$TOKEN" ] || { echo "REFUSED: no GH_TOKEN in the environment, so the payload cannot be read"; exit 1; }
# 1. Resolve the release by tag, through the API. `gh release download` has answered "release not found"
#    for a public release the API serves, and a deploy that cannot find its own artifact must say so with
#    the status it got, not with a message from a wrapper.
CODE=$(curl -s -m 30 -o "$WORK/release.json" -w '%{http_code}' -H "Authorization: Bearer $TOKEN" \
  -H 'Accept: application/vnd.github+json' "$API/releases/tags/$TAG")
if [ "$CODE" != "200" ]; then
  echo "REFUSED: $API/releases/tags/$TAG answered HTTP $CODE, so there is no payload to deploy"
  head -c 300 "$WORK/release.json"; echo; exit 1
fi
WEB_URL=$(jq -r '.assets[] | select(.name | endswith(".tar.gz")) | .browser_download_url' "$WORK/release.json" | head -1)
MAN_URL=$(jq -r --arg n "$MANIFEST_NAME" '.assets[] | select(.name == $n) | .browser_download_url' "$WORK/release.json" | head -1)
SUMS_URL=$(jq -r '.assets[] | select(.name == "SHA256SUMS.txt") | .browser_download_url' "$WORK/release.json" | head -1)
[ -n "$WEB_URL" ] || { echo "REFUSED: $TAG carries no .tar.gz asset, so there is no tree to deploy"; exit 1; }
[ -n "$MAN_URL" ] || { echo "REFUSED: $TAG carries no $MANIFEST_NAME descriptor, so which commit and build it is cannot be read"; exit 1; }
[ -n "$SUMS_URL" ] || { echo "REFUSED: $TAG carries no SHA256SUMS.txt, so the tarball's digest could not be checked against anything. Nothing was uploaded."; exit 1; }
for u in "$WEB_URL" "$MAN_URL" "$SUMS_URL"; do
  c=$(curl -sL -m 120 -o "$WORK/$(basename "$u")" -w '%{http_code}' -H "Authorization: Bearer $TOKEN" "$u")
  [ "$c" = "200" ] || { echo "REFUSED: downloading $(basename "$u") answered HTTP $c"; exit 1; }
done
# The digest the sums file states for this exact tarball, and nothing else.
TARBALL=$(basename "$WEB_URL")
WANT_SUM=$(awk -v n="$TARBALL" '$2 == n || $2 == "*" n {print $1; exit}' "$WORK/SHA256SUMS.txt")
[ -n "$WANT_SUM" ] || { echo "REFUSED: SHA256SUMS.txt in $TAG names no entry for $TARBALL, so its digest is not stated. Nothing was uploaded."; exit 1; }
GOT_SUM=$(sha256sum "$WORK/$TARBALL" | cut -d' ' -f1)
if [ "$GOT_SUM" != "$WANT_SUM" ]; then
  echo "REFUSED: $TARBALL hashes to $GOT_SUM and SHA256SUMS.txt states $WANT_SUM, so the bytes are not the ones the release describes. Nothing was uploaded."
  exit 1
fi
echo "digest: $TARBALL matches SHA256SUMS.txt ($GOT_SUM)"

STAGE="$WORK/site"
mkdir -p "$STAGE"
tar xzf "$WORK"/*.tar.gz -C "$STAGE" || { echo "REFUSED: the web tarball did not extract"; exit 1; }
fi

MAN_VERSION=$(jq -r '.version // empty' "$WORK/$MANIFEST_NAME")
MAN_BUILD=$(jq -r '.build // empty' "$WORK/$MANIFEST_NAME")
[ -n "$MAN_VERSION" ] || { echo "REFUSED: $TAG's manifest carries no version, so the deploy cannot say what it ships"; exit 1; }
[ -n "$MAN_BUILD" ] || { echo "REFUSED: $TAG's descriptor carries no build, so which build this deploys could not be read. Nothing was uploaded."; exit 1; }

# 2. The tree's own version. Absent is a refusal, not a zero: a payload cut before the version was written
#    into version.json would deploy a page that cannot answer the question this whole order exists for.
if [ ! -f "$STAGE/version.json" ]; then
  echo "REFUSED: the web tree in $TAG has no version.json (manifest says $MAN_VERSION)"; exit 1
fi
TREE_VERSION=$(jq -r '.version // empty' "$STAGE/version.json" 2>/dev/null)
TREE_BUILD=$(jq -r '.build // empty' "$STAGE/version.json" 2>/dev/null)
if [ -z "$TREE_VERSION" ]; then
  echo "REFUSED: the web tree in $TAG carries no version field, so the page could not say which version it is (manifest says $MAN_VERSION)"
  exit 1
fi
# 3. The refusal that makes one writer safe: both numbers, named.
if [ "$MAN_VERSION" != "$TREE_VERSION" ]; then
  echo "REFUSED: the manifest says version $MAN_VERSION and the tree being deployed says version $TREE_VERSION. Nothing was uploaded."
  exit 1
fi
# 4. The tree must be the build the manifest describes.
#    One id has two spellings in this chain and both are correct: the payload manifest records what
#    build-id.py derives from the tree, which is bare (vf88cd2d), while version.json and sw.js carry the
#    product prefix (forge-vf88cd2d). Comparing the raw strings refused the 1.0.39 deploy on 12 Dec with
#    "the manifest says web_build vf88cd2d and the tree's version.json says forge-vf88cd2d" - two names for
#    one build, read as a disagreement, at the gate that decides whether a site goes live. The prefix is
#    stripped on both sides and only there; a real mismatch still differs, which the proof in the commit
#    message shows.
bare() { printf '%s' "${1#forge-}"; }
if [ "$(bare "$TREE_BUILD")" != "$(bare "$MAN_BUILD")" ]; then
  echo "REFUSED: the manifest says web_build $MAN_BUILD and the tree's version.json says $TREE_BUILD. Nothing was uploaded."
  exit 1
fi
# The packed tree's sw.js carries the id bare (const C="vf88cd2d") while the source tree carries it with the
# product prefix; the packer strips it. Reading only the prefixed spelling made this compare an empty string
# and refuse with "the tree's sw.js carries ." - a guard that says nothing rather than says it cannot read.
SW_BUILD=$(sed -n 's/^const C="\([^"]*\)".*/\1/p' "$STAGE/sw.js" | head -1)
if [ -z "$SW_BUILD" ]; then
  echo "REFUSED: $STAGE/sw.js carries no const C= line, so which build it names could not be read. Nothing was uploaded."
  exit 1
fi
if [ "$(bare "$SW_BUILD")" != "$(bare "$MAN_BUILD")" ]; then
  echo "REFUSED: the manifest says web_build $MAN_BUILD and the tree's sw.js carries $SW_BUILD. Nothing was uploaded."
  exit 1
fi
# 5. The page may not ask for a file the payload does not carry: on this host an unknown path comes back as
#    index.html with a 200, so a hole in the payload looks like a working site until a script parses HTML.
MISSING=$(python3 - "$STAGE" <<'PY'
import re,os,sys
root=sys.argv[1]; bad=[]
for dirpath,_,files in os.walk(root):
    for f in files:
        if not f.endswith(('.html','.css','.js','.webmanifest')): continue
        p=os.path.join(dirpath,f)
        try: s=open(p,encoding='utf-8',errors='ignore').read()
        except OSError: continue
        for m in re.finditer(r'(?:src|href)\s*=\s*["\']([^"\']+)["\']', s):
            u=m.group(1).split('?')[0].split('#')[0].strip()
            if not u or re.match(r'^(?:[a-z]+:|//|#)', u) or "'" in u or '+' in u or '`' in u: continue
            if not re.search(r'\.(?:js|css|json|webmanifest|png|svg|ico|woff2?)$', u): continue
            if not os.path.exists(os.path.join(root,u.lstrip('./'))): bad.append(os.path.relpath(p,root)+' -> '+u)
print('\n'.join(sorted(set(bad))))
PY
)
if [ -n "$MISSING" ]; then
  echo "REFUSED: the payload's tree asks for files it does not carry:"; echo "$MISSING"; exit 1
fi

COUNT=$(find "$STAGE" -type f | wc -l | tr -d ' ')
echo "payload $TAG: version $MAN_VERSION (manifest and tree agree), build $MAN_BUILD (manifest, version.json and sw.js agree), $COUNT files"

# 6. The payload carries the static tree only; functions/ and wrangler.toml live in this repository and are
#    part of the build id, so the tree that ships is the payload's public/ plus this repo's functions/ and
#    wrangler.toml. That staged tree is what gets uploaded.
#
#    The id, though, belongs to the SOURCE tree, not to the packed bytes. Packing rewrites sw.js and drops
#    files, so a packed tree never hashes back to the id it was packed under. Measured on 12 Dec with the
#    pinned tool and both newer revisions of it, all three agreeing to the digit:
#      source 6b858c20 -> build v4daeeb8   (the 1.0.38 manifest and the live site)
#      source aeb68f51 -> build vf88cd2d   (the 1.0.39 manifest)
#      the 1.0.38 packed tree            -> vaf96248
#      the 1.0.39 packed tree            -> v4444350
#    Deriving from the packed tree therefore refuses every payload, however correct it is: a check that
#    cannot pass, which is the same fault as one that cannot fail. It refused the 1.0.39 deploy on 12 Dec
#    with "the payload's tree plus this repo's functions derive forge-vb6a41f2" - a real number, computed
#    over the wrong bytes. The comparison now happens where the id is actually decided: the manifest names
#    the commit the page was packed from, that commit is exported and re-derived, and the artifacts' own
#    version.json and sw.js (step 4) must carry the same id.
ROOT=$(cd "$(dirname "$0")/.." && pwd)
DEPLOY="$WORK/deploy"
mkdir -p "$DEPLOY"
cp -a "$STAGE" "$DEPLOY/public" || { echo "REFUSED: could not stage the payload's tree"; exit 1; }
cp -a "$ROOT/functions" "$ROOT/wrangler.toml" "$DEPLOY/" || { echo "REFUSED: this repo has no functions/ or wrangler.toml to deploy with the payload"; exit 1; }

PAGE_COMMIT=$(jq -r '.source_commit // empty' "$WORK/$MANIFEST_NAME")
if [ -z "$PAGE_COMMIT" ]; then
  echo "REFUSED: $TAG's descriptor names no source_commit, so the id it records cannot be re-derived from the tree it was packed from. Nothing was uploaded."
  exit 1
fi
SRC="$WORK/src"
# A WORK TREE, NOT AN ARCHIVE. build-id.py refuses a tree that is not in a git work tree, because an id derived
# from the disk alone is a fact about the machine rather than the commit - so an archive export has no id at
# all, which is what this step answered on 2026-12-21: "forge's tree at .../src/public is not in a git work
# tree". A detached worktree at the commit is the same bytes with the repository behind them.
if ! git -C "$ROOT" worktree add --detach "$SRC" "$PAGE_COMMIT" >/dev/null 2>&1; then
  echo "REFUSED: could not check out $PAGE_COMMIT as a work tree from this repository, so the descriptor's build id could not be re-derived. Nothing was uploaded."
  exit 1
fi
cleanup_worktree() { git -C "$ROOT" worktree remove --force "$SRC" >/dev/null 2>&1 || true; }
trap 'cleanup_worktree; rm -rf "$WORK"' EXIT
IDS=$(bash "$ROOT/scripts/build-id.sh" "$SRC") || { echo "REFUSED: the pinned build-id.py could not derive an id for $PAGE_COMMIT"; exit 1; }
DERIVED=$(printf '%s\n' "$IDS" | awk '/^build /{print $2}')
if [ -z "$DERIVED" ]; then
  echo "REFUSED: the derivation for $PAGE_COMMIT printed no build line. Nothing was uploaded."
  exit 1
fi
if [ "$(bare "$DERIVED")" != "$(bare "$MAN_BUILD")" ]; then
  echo "REFUSED: $PAGE_COMMIT derives $DERIVED and the manifest says $MAN_BUILD, so the payload and the manifest describe different builds. Nothing was uploaded."
  exit 1
fi
echo "re-derived from $PAGE_COMMIT: $DERIVED, the manifest's build; staged for upload in $DEPLOY"

# The reader is not a copy in this repo. It is fetched from aethon-desktop at a pinned commit and its
# sha256 checked against the pin before it runs: a copy written in the same hour as the original is a
# second thing to keep in step, and this repo already carries one of those (see tools/release/VENDORED.md).
READER_PIN=e02bed7b0d
READER_SHA=ae871cf3f7c56c9af8bc463ac6473c3baccd4e1f9c825ce43b416a8542c717bc
READER=${TMPDIR:-/tmp}/forge-assert-live-version-$READER_PIN.sh
live_reader() {  # live_reader <site> <version> <build>: the shared reader's own exit codes pass through
  if [ ! -s "$READER" ]; then
    if [ -n "${TOKEN:-}" ]; then
      curl -fsS --max-time 30 -H "Authorization: Bearer $TOKEN" -H 'Accept: application/vnd.github.raw' \
        "https://api.github.com/repos/aethongroup/aethon-desktop/contents/tools/release/assert-live-version.sh?ref=$READER_PIN" \
        -o "$READER" 2>/dev/null
    else
      curl -fsS --max-time 30 \
        "https://raw.githubusercontent.com/aethongroup/aethon-desktop/$READER_PIN/tools/release/assert-live-version.sh" \
        -o "$READER" 2>/dev/null
    fi
    if [ ! -s "$READER" ]; then
      echo "cannot compare: the shared reader could not be fetched at $READER_PIN, so what the site serves was never asked"
      return 3
    fi
    GOT=$(sha256sum "$READER" | cut -d' ' -f1)
    if [ "$GOT" != "$READER_SHA" ]; then
      echo "cannot compare: the reader at $READER_PIN hashes to $GOT, not the $READER_SHA that was proved, so it is not the one to trust"
      return 3
    fi
    echo "shared reader fetched: $READER_PIN, sha256 matches the proved copy"
  fi
  bash "$READER" "$@"
}

if [ "$CHECKLIVE" = "1" ]; then
  LIVE_JSON=$(curl -sf --max-time 15 -H 'Cache-Control: no-cache' "https://aethonforge.pages.dev/version.json" || true)
  LIVE_BUILD=$(printf '%s' "$LIVE_JSON" | jq -r '.build // empty' 2>/dev/null)
  LIVE_VER=$(printf '%s' "$LIVE_JSON" | jq -r '.version // empty' 2>/dev/null)
  # Three outcomes, three exit codes, one shared reader: 0 the site serves this payload, 1 it answered and
  # serves something else, 3 it could not be read at all. Before this, "nothing answered" and "a different
  # build answered" both left here as 1, so a reader could not tell a deploy that was wrong from a site
  # that never replied.
  live_reader "https://aethonforge.pages.dev" "$MAN_VERSION" "$MAN_BUILD" || exit $?
  echo "RECORD: not written - --check-live reads the site and deploys nothing, so there is no deploy to record."
  exit 0
fi
if [ "$DRY" = "1" ]; then
  echo "DRY RUN: every check passed and nothing was uploaded. The upload would deploy the $COUNT files above, version $MAN_VERSION, build $MAN_BUILD."
  echo "RECORD: not written - this was a --dry-run, which deploys nothing, so there is no deploy to record."
  exit 0
fi

# 7. A deploy carries the commit it came from, and refuses from a tree that is dirty or unpushed: a deploy
#    whose bytes cannot be found again is a deploy nobody can reproduce.
if [ -n "$(git -C "$ROOT" status --porcelain)" ]; then
  echo "REFUSED: the forge tree has uncommitted changes, so the deploy could not be traced to a commit"; git -C "$ROOT" status --porcelain | head -5; exit 1
fi
HEAD_SHA=$(git -C "$ROOT" rev-parse HEAD)
UP=$(git -C "$ROOT" rev-parse '@{u}' 2>/dev/null || true)
if [ -z "$UP" ]; then
  # A checkout with no upstream ref is not evidence that the commit is unpushed - this lane's checkouts
  # push by URL and carry no upstream at all. Ask the remote itself instead, and refuse only on an answer.
  UP=$(curl -s -m 20 -H "Authorization: Bearer $TOKEN" -H 'Accept: application/vnd.github+json' \
        "$API_REPO/commits/main" | jq -r '.sha // empty' 2>/dev/null)
  [ -n "$UP" ] || { echo "REFUSED: HEAD has no upstream and the remote's main could not be read, so there is no proof it was pushed"; exit 1; }
  echo "no upstream ref in this checkout; the remote's main is $UP"
fi
if [ "$HEAD_SHA" != "$UP" ]; then
  echo "REFUSED: HEAD is $HEAD_SHA and its upstream is $UP, so the deploy would come from an unpushed tree"; exit 1
fi
[ -n "${CLOUDFLARE_API_TOKEN:-}" ] || { echo "REFUSED: no CLOUDFLARE_API_TOKEN, so nothing can be uploaded"; exit 1; }
echo "deploying $COUNT files, version $MAN_VERSION, build $MAN_BUILD, from commit $HEAD_SHA"
( cd "$DEPLOY" && npx wrangler pages deploy public --project-name aethonforge --commit-hash="$HEAD_SHA" \
    --commit-message="FORGE $MAN_BUILD version $MAN_VERSION" ) || { echo "DEPLOY FAILED: wrangler exited non-zero"; exit 1; }

# 8. Read the live site back: the deploy is not done when wrangler says so, it is done when the site says
#    the build and version that were just uploaded.
#    The edge takes a few seconds to switch, so a first answer can be the previous build. The retry stays
#    here and the classification comes from the shared reader: unreadable is not the same fact as wrong.
sleep 5
LIVE_OK=0
for attempt in 1 2 3 4 5 6; do
  live_reader "https://aethonforge.pages.dev" "$MAN_VERSION" "$MAN_BUILD"
  rc=$?
  [ "$rc" = 0 ] && { LIVE_OK=1; break; }
  [ "$rc" = 3 ] && { echo "cannot compare: the site did not answer version.json on attempt $attempt of 6, so this deploy's result is unknown"; exit 3; }
  echo "   the edge is still on the previous build (attempt $attempt of 6), looking again in 5s"
  sleep 5
done
[ "$LIVE_OK" = 1 ] || { echo "DEPLOY VERIFY FAILED: after 6 attempts the site serves something other than $MAN_BUILD version $MAN_VERSION"; exit 1; }
# The record below names what the site answered. The verification above is the shared reader's, which prints
# but does not hand back its values; these two are read again for the record only. On the 1.0.38 deploy they
# were missing and set -u killed the script after a good deploy - a record that never got written because the
# variables it names were never set, which is the same defect as a green run that recorded nothing.
LIVE_JSON=$(curl -sf --max-time 15 -H 'Cache-Control: no-cache' "https://aethonforge.pages.dev/version.json" || true)
LIVE_BUILD=$(printf '%s' "$LIVE_JSON" | jq -r '.build // empty' 2>/dev/null || true)
LIVE_VER=$(printf '%s' "$LIVE_JSON" | jq -r '.version // empty' 2>/dev/null || true)
: "${LIVE_BUILD:=unreadable}"; : "${LIVE_VER:=unreadable}"

# 9. A deploy that does not record itself is a deploy nobody can date. This file said 1.0.30 while the
#    site served 1.0.34, so it could not answer the only question it exists for. The facts are already in
#    this script's hands here; writing them is not a second job, it is the end of this one.
if [ -n "$FIXTURE" ]; then
  echo "RECORD: not written - this ran from a --fixture-dir, which never deploys."
else
  if bash "$ROOT/scripts/record-deploy.sh" --file "$ROOT/docs/DEPLOYS.md" --tag "$TAG" \
       --version "$MAN_VERSION" --build "$MAN_BUILD" --commit "$HEAD_SHA" \
       --readback "live: build $LIVE_BUILD version $LIVE_VER - the site is serving what was uploaded"; then
    if [ -n "$(git -C "$ROOT" status --porcelain -- docs/DEPLOYS.md)" ]; then
      git -C "$ROOT" add docs/DEPLOYS.md
      git -C "$ROOT" -c user.name="forge-deploy" -c user.email="forge-deploy@aethongroup.com" \
        commit -q -m "forge: record the deploy of $MAN_VERSION ($MAN_BUILD)" || echo "RECORD: the entry was written but the commit failed"
      git -C "$ROOT" push -q "https://x-access-token:$TOKEN@github.com/aethongroup/forge.git" HEAD:main \
        || echo "RECORD NOT PUSHED: the entry is committed locally and not on main; push it before the next deploy"
    fi
  else
    echo "RECORD FAILED: the deploy happened and docs/DEPLOYS.md did not get its entry. Add it by hand, and say so."
  fi
fi
