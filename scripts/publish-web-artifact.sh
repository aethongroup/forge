#!/bin/bash
# Publish the deployed web tree as the bytes the payload lane packs, plus a sibling record saying where
# those bytes came from.
#
# Why the sibling exists: the tree names itself (public/sw.js `const C="forge-v<id>"`), but nothing in the
# tree says which commit produced it, and the tree cannot carry that - a file added for provenance would
# change the hash the id is derived from, so the record would rename the thing it describes. So the record
# is published beside the tarball, never inside it. main asked for exactly this shape on 2026-12-11:
# "the id names the bytes, and a sibling record names where the bytes came from".
#
# It publishes. It does not deploy, does not stamp, and does not touch the counter: the tree must already
# carry the id its own bytes derive, or nothing is published.
#
# Cutting the release this publishes to: POST /repos/<repo>/releases with a `target_commitish` of twelve
# characters answers 422 "tag_name is not a valid tag" and "invalid target_commitish" - a message about the
# tag that is really about the commit-ish, and it cost two attempts on 11 Dec. Pass the full 40-character sha.
#
# Usage: scripts/publish-web-artifact.sh [--dry-run]
#   Env: PUBLISH_TOKEN (or the vault path below), RELEASE_REPO (default aethongroup/aethon-desktop),
#        PRODUCED_BY (free text saying whether CI or a local run made these bytes - required, because a
#        record that does not say that is how a local run gets read later as proof that CI ran).
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
DRY=0; [ "${1:-}" = "--dry-run" ] && DRY=1
REPO=${RELEASE_REPO:-aethongroup/aethon-desktop}
TOKEN=${PUBLISH_TOKEN:-$(cat /home/sandbox/.vault/github-pat-aethon-ci-agent-b4ca71/password 2>/dev/null)}
[ -n "${PRODUCED_BY:-}" ] || { echo "REFUSED: PRODUCED_BY is empty. Say whether CI or a local run produced these bytes."; exit 1; }
IDS=$(bash scripts/build-id.sh "$(pwd)") || { echo "FAIL: the pinned build-id tool could not derive an id for this tree"; exit 1; }
DERIVED=$(printf '%s\n' "$IDS" | awk '/^build /{print substr($2,2)}')
# The commit the served bytes came from, as the pinned tool reports it - not HEAD, which may be newer
# commits that never touched public/, functions/ or wrangler.toml. A record naming HEAD would say "these
# bytes came from a commit that did not make them".
# The commit that last changed the served paths - not HEAD (the pinned tool's "tree" line is HEAD, which may
# be newer commits that never touched public/, functions/ or wrangler.toml) and not a bare "HEAD" either: a
# record naming HEAD would say "these bytes came from a commit that did not make them".
COMMIT=$(git log -1 --format=%H -- public functions wrangler.toml 2>/dev/null)
HEAD_COMMIT=$(git rev-parse HEAD 2>/dev/null)
[ -n "$COMMIT" ] && [ -n "$HEAD_COMMIT" ] || { echo "REFUSED: this is not a git checkout, so the record could not name the commit the bytes came from"; exit 1; }
CARRIED=$(grep -o 'forge-v[0-9a-z]*' public/sw.js | head -1)
[ "forge-v$DERIVED" = "$CARRIED" ] || { echo "REFUSED: public/sw.js carries $CARRIED and this tree's bytes derive forge-v$DERIVED"; exit 1; }
[ -z "$(git status --porcelain -- public functions wrangler.toml)" ] || { echo "REFUSED: public/, functions/ or wrangler.toml carry uncommitted changes, so the bytes are not a commit"; exit 1; }
VID=v$DERIVED
ID=forge-$VID
TAR=forge-web-$VID.tar.gz
JSON=forge-web-$VID.json
tar -czf "/tmp/$TAR" public || exit 1
N=$(find public -type f | wc -l)
IN=$(tar -tzf "/tmp/$TAR" | grep -vc '/$' || true)
[ "$IN" = "$N" ] || { echo "REFUSED: the archive holds $IN files and public/ holds $N"; exit 1; }
SHA=$(sha256sum "/tmp/$TAR" | cut -d' ' -f1)
BYTES=$(stat -c %s "/tmp/$TAR")
# The zip is the asset the download router will actually offer, so it is built from the same tree in the
# same run and counted the same way. A tar.gz alone made the FORGE Web row read "no build published"
# while aethonforge.pages.dev served a real page: the router only treats a .zip as an eligible web asset,
# and that is right - a person on Windows cannot double-click a tar.gz. The tarball stays, because the
# payload lane packs it and a published asset is not removed to tidy a list.
ZIP=forge-web-$VID.zip
rm -f "/tmp/$ZIP"
(cd "$(pwd)" && zip -qr "/tmp/$ZIP" public) || { echo "REFUSED: the zip could not be built"; exit 1; }
ZIN=$(unzip -Z1 "/tmp/$ZIP" | grep -vc '/$' || true)
[ "$ZIN" = "$N" ] || { echo "REFUSED: the zip holds $ZIN files and public/ holds $N"; exit 1; }
ZSHA=$(sha256sum "/tmp/$ZIP" | cut -d' ' -f1)
ZBYTES=$(stat -c %s "/tmp/$ZIP")
python3 - "$ID" "$COMMIT" "$HEAD_COMMIT" "$TAR" "$SHA" "$BYTES" "$N" "$PRODUCED_BY" "$ZIP" "$ZSHA" "$ZBYTES" > "/tmp/$JSON" <<'PY'
import json,sys
i,c,h,t,s,b,n,p,z,zs,zb=sys.argv[1:12]
json.dump({"id":i,"forge_commit":c,"head_commit":h,"site":"https://aethonforge.pages.dev","asset":t,
           "asset_sha256":s,"asset_bytes":int(b),"files":int(n),"tree":"public","produced_by":p,
           "web_asset":z,"web_asset_sha256":zs,"web_asset_bytes":int(zb)},
          sys.stdout,indent=2,sort_keys=False)
sys.stdout.write("\n")
PY
echo "id $ID, commit $COMMIT, $N files, tar.gz $BYTES bytes sha256 $SHA, zip $ZBYTES bytes sha256 $ZSHA"
if [ "$DRY" = "1" ]; then echo "DRY RUN: wrote /tmp/$TAR and /tmp/$JSON, published nothing"; exit 0; fi
[ -n "$TOKEN" ] || { echo "REFUSED: no token to publish with"; exit 1; }
RID=$(curl -s -H "authorization: token $TOKEN" "https://api.github.com/repos/$REPO/releases/tags/forge-web-$VID" | python3 -c 'import json,sys;print(json.load(sys.stdin).get("id",""))')
[ -n "$RID" ] || { echo "REFUSED: no release tagged forge-web-$VID in $REPO; the tag is cut by the ship, not here"; exit 1; }
for A in "$TAR:/tmp/$TAR:application/gzip" "$ZIP:/tmp/$ZIP:application/zip" "$JSON:/tmp/$JSON:application/json"; do
  NAME=${A%%:*}; REST=${A#*:}; PATHIN=${REST%%:*}; CT=${REST##*:}
  HAVE=$(curl -s -H "authorization: token $TOKEN" "https://api.github.com/repos/$REPO/releases/$RID/assets" | python3 -c "import json,sys;print([a['name'] for a in json.load(sys.stdin) if a['name']=='$NAME'])")
  if [ "$HAVE" != "[]" ]; then echo "SKIP: $NAME is already on the release, and this does not overwrite a published asset"; continue; fi
  curl -s -X POST -H "authorization: token $TOKEN" -H "content-type: $CT" --data-binary "@$PATHIN" \
    "https://uploads.github.com/repos/$REPO/releases/$RID/assets?name=$NAME" \
    | python3 -c "import json,sys;d=json.load(sys.stdin);print('published',d.get('name'),d.get('size'),d.get('state'),d.get('browser_download_url'))"
done
