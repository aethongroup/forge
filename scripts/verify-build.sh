#!/usr/bin/env bash
# Post-deploy build check: the served page, the served service worker and the build endpoint must all
# agree with the build on disk. It only reads - it must never write, so it cannot move the build it checks.
set -u
BASE="${1:-https://aethonforge.pages.dev}"
here="$(dirname "$0")/.."
fail=0
stamp_disk="$(grep -o 'forge-v[0-9a-z]*' "$here/public/index.html" | head -1)"
stamp_sw_disk="$(grep -o 'forge-v[0-9a-z]*' "$here/public/sw.js" | head -1)"
page="$(mktemp)"; sw="$(mktemp)"
curl -sf "$BASE/" -o "$page" || { echo "FAIL cannot fetch the page"; exit 1; }
curl -sf "$BASE/sw.js" -o "$sw" || { echo "FAIL cannot fetch sw.js"; exit 1; }
health="$(curl -sf "$BASE/health" || true)"
stamp_page="$(grep -o 'forge-v[0-9a-z]*' "$page" | head -1)"
stamp_sw="$(grep -o 'forge-v[0-9a-z]*' "$sw" | head -1)"
stamp_health="$(printf '%s' "$health" | grep -o 'forge-v[0-9a-z]*' | head -1)"
# The hash ignores the version on purpose, so it answers "which content is live", never "which build".
# Print both, labelled, so nobody uses the fingerprint to answer the build-id question.
fingerprint(){ { find "$here/public" "$here/functions" -type f ! -name sw.js ! -name index.html -print0 2>/dev/null | sort -z | xargs -0 sha256sum;
  sed "s/forge-v[0-9a-z]*/forge-vX/g" "$here/public/sw.js" | sha256sum
  sed "s/forge-v[0-9a-z]*/forge-vX/g" "$here/public/index.html" | sha256sum; sha256sum "$here/wrangler.toml"; } 2>/dev/null | sha256sum | cut -d" " -f1; }
echo "content fingerprint (disk): $(fingerprint)"
echo "build id (disk): ${stamp_disk:-none} | served page: ${stamp_page:-none} | served sw: ${stamp_sw:-none} | health: ${stamp_health:-none}"
for pair in "page:${stamp_page}:${stamp_disk}" "sw:${stamp_sw}:${stamp_sw_disk}" "health:${stamp_health}:${stamp_disk}"; do
  what="${pair%%:*}"; rest="${pair#*:}"; served="${rest%%:*}"; disk="${rest#*:}"
  [ -n "$served" ] && [ "$served" = "$disk" ] || { echo "FAIL $what serves '${served:-nothing}' but disk builds '$disk'"; fail=1; }
done
a="$(sha256sum "$page" | cut -d' ' -f1)"; b="$(sha256sum "$here/public/index.html" | cut -d' ' -f1)"
[ "$a" = "$b" ] || { echo "FAIL served page bytes differ from disk: $a vs $b"; fail=1; }
rm -f "$page" "$sw"
[ "$fail" = "0" ] && { echo "BUILD VERIFIED: page, sw and health all match disk ($stamp_disk)"; exit 0; }
echo "BUILD VERIFICATION FAILED"; exit 1
