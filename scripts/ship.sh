#!/bin/bash
# Forge ship pipeline. Gates first; nothing is staged or deployed if a gate fails.
# Usage: scripts/ship.sh --gates   gates only
#        scripts/ship.sh           gates, cache bump, deploy, live verify, package
# Scroll/fit gates are run separately (they exceed one tool call): tests/check-scroll.js with VP=0,1,2 then VP=3,4,5.
set -u
cd "$(dirname "$0")/.." || exit 1
export PPT=${PPT:-/tmp/forge/t/node_modules/puppeteer-core}
FAILED=0
SKIP_GATES=${SKIP_GATES:-0}
STAMP_A=/tmp/forge/gate-a
STAMP_B=/tmp/forge/gate-b
STAMP_RED=/tmp/forge/gate-red
# ALLOW_RED names gates that may be red for THIS ship without blocking it (space separated), for a known,
# named, reported gap: the gate still runs and still prints GATE RED, and the stamp records what was allowed.
# Why one gate is escapable and another is not: ALLOW_RED exists for ONE known gap (machine-translated
# strings) that is reported when it fires. tests/check-app-triggers.js is deliberately NOT escapable: a
# trigger that builds the wrong app is a silent wrong answer the user cannot see, so the only way past it
# is a code change to the line below, reviewed on purpose. Do not "fix" the asymmetry.
ALLOW_RED=${ALLOW_RED:-}
# The cache-version bump changes sw.js on every deploy, so that one line is normalised out of the hash.
tree_hash(){ { find public functions -type f ! -name sw.js ! -name index.html -print0 2>/dev/null | sort -z | xargs -0 sha256sum;
  sed "s/forge-v[0-9]*/forge-vX/g" public/sw.js | sha256sum
  sed "s/forge-v[0-9]*/forge-vX/g" public/index.html | sha256sum; sha256sum wrangler.toml; } | sha256sum | cut -d" " -f1; }
allowed(){ [ -n "$ALLOW_RED" ] || return 1; for a in $ALLOW_RED; do case "$*" in *"$a"*) return 0;; esac; done; return 1; }
run(){ echo "---- $*"; "$@" || { if allowed "$*"; then echo "GATE RED, ALLOWED BY ALLOW_RED: $*"; RED_NOTE="${RED_NOTE:-}$* ;"; else echo "GATE FAILED: $*"; FAILED=1; fi; }; }
if [ "${1:-}" = "--gates-a" ]; then
  run node tests/check-rename.js; run node tests/check-dicts.js; run node tests/check-app-keyword-collisions.js; run node tests/check-brand-names.js; run node tests/check-langs.js; run node tests/check-i18n-ui.js; run node tests/check-en-leak.js; run node tests/check-lang-detect.js
  run node tests/check-form-handoff.mjs; run node tests/check-flow.js; run node tests/check-tabfade.js; run node tests/check-open-mark.js; run node tests/check-open-timing.js; run node tests/check-open-dispatch.js; run node tests/check-safe-area.js; run node tests/check-legal-links.js; run node tests/check-glass.js; run node tests/check-perms.js; run node tests/check-perms-real.js; run node tests/check-orphan.js; run node tests/check-bidi.js; run node tests/check-overlay-hit.js; run node tests/check-publish.js; run node tests/check-unmet.js; run node tests/check-placeholders.js; run node tests/check-open-mark.js
  if [ "$FAILED" != "0" ]; then echo "SHIP BLOCKED: a gate failed."; exit 1; fi
  tree_hash > "$STAMP_A"; echo "half A passed and stamped: $(cat "$STAMP_A")"
  if [ -n "${RED_NOTE:-}" ]; then printf '%s %s\n' "$(cat "$STAMP_A")" "$RED_NOTE" > "$STAMP_RED"; echo "ALLOWED RED recorded for this stamp: $RED_NOTE"; else rm -f "$STAMP_RED"; fi
  exit 0
fi
if [ "${1:-}" = "--gates-b" ]; then
  (cd public && python3 -m http.server 8099 --bind 127.0.0.1 >/tmp/ship-srv.log 2>&1 & echo $! > /tmp/ship-srv.pid)
  sleep 1
  BASE=http://127.0.0.1:8099/ node tests/check-theme-flash.js || { echo "GATE FAILED: theme flash"; FAILED=1; }
  BASE=http://127.0.0.1:8099/ node tests/check-lsw.js || { echo "GATE FAILED: language switcher"; FAILED=1; }
  BASE=http://127.0.0.1:8099/ node tests/check-open-layer.js || { echo "GATE FAILED: opening layer mark is promoted or the app never filled under it"; FAILED=1; }
  BASE=http://127.0.0.1:8099/ node tests/check-open-rafstarve.js || { echo "GATE FAILED: the cover cannot leave when no frame is delivered"; FAILED=1; }
  BASE=http://127.0.0.1:8099/ node tests/check-backup.js || { echo "GATE FAILED: backup/restore"; FAILED=1; }
  BASE=http://127.0.0.1:8099/ node tests/check-projects.js || { echo "GATE FAILED: projects manager"; FAILED=1; }
  BASE=http://127.0.0.1:8099/ node tests/check-singlefile.js || { echo "GATE FAILED: single-file export"; FAILED=1; }
  BASE=http://127.0.0.1:8099/ node tests/check-qr.js || { echo "GATE FAILED: QR code"; FAILED=1; }
  BASE=http://127.0.0.1:8099/ node tests/check-wab.js || { echo "GATE FAILED: floating WhatsApp"; FAILED=1; }
  BASE=http://127.0.0.1:8099/ node tests/check-shop.js || { echo "GATE FAILED: store on the site"; FAILED=1; }
  BASE=http://127.0.0.1:8099/ node tests/check-store-ui.js || { echo "GATE FAILED: store dashboard"; FAILED=1; }
  BASE=http://127.0.0.1:8099/ node tests/check-course.js || { echo "GATE FAILED: course"; FAILED=1; }
  BASE=http://127.0.0.1:8099/ node tests/check-glass.js || { echo "GATE FAILED: glass surfaces"; FAILED=1; }
  BASE=http://127.0.0.1:8099/ node tests/check-fitrow.js || { echo "GATE FAILED: toolbar buttons off screen"; FAILED=1; }
  BASE=http://127.0.0.1:8099/ node tests/check-app-row-rtl.js || { echo "GATE FAILED: the app row under the greeting is clipped, overlapping, unreadable or not in Arabic"; FAILED=1; }
  BASE=http://127.0.0.1:8099/ node tests/check-app-i18n.js || { echo "GATE FAILED: an app template has no real name and description in every dictionary"; FAILED=1; }
  # Chunked on purpose: 36 fixtures in one browser exhausted this box and the tail came back "Connection
  # closed", and a call that is killed reports nothing at all. Each chunk is its own browser and its own call.
  for grp in "todo notes calc timer money habit" "book invoice cards stock attendance grades" "counter contacts bmi installment pomodoro water" "unit sales order team places video"; do
    ONLY="$grp" BASE=http://127.0.0.1:8099/ node tests/check-app-triggers.js || { echo "GATE FAILED: app triggers in chunk [$grp]"; FAILED=1; }
  done
  # One phase per process, already supported by the gate; the parent process used to spawn all five in one call.
  for ph in nochange change remove quota fail; do
    PHASES=$ph node tests/check-ai-diff.js || { echo "GATE FAILED: ai diff phase [$ph]"; FAILED=1; }
  done
  kill $(cat /tmp/ship-srv.pid) 2>/dev/null || true
  if [ "$FAILED" != "0" ]; then echo "SHIP BLOCKED: a server gate failed."; exit 1; fi
  tree_hash > "$STAMP_B"; echo "half B passed and stamped: $(cat "$STAMP_B")"; exit 0
fi
if [ "$SKIP_GATES" != "1" ]; then
  run node tests/check-rename.js
  run node tests/check-dicts.js
  run node tests/check-brand-names.js
  run node tests/check-langs.js
  run node tests/check-brand.js
  run node tests/check-i18n-ui.js
  run node tests/check-lang-detect.js
  run node tests/check-flow.js
  run node tests/check-tabfade.js
  run node tests/check-open-mark.js
  run node tests/check-open-timing.js
  run node tests/check-open-dispatch.js
  run node tests/check-safe-area.js
  run node tests/check-legal-links.js
  run node tests/check-glass.js
  run node tests/check-perms.js
  run node tests/check-perms-real.js
  run node tests/check-orphan.js
  run node tests/check-bidi.js
  run node tests/check-overlay-hit.js
  run node tests/check-publish.js; run node tests/check-unmet.js; run node tests/check-placeholders.js
  (cd public && python3 -m http.server 8099 --bind 127.0.0.1 >/tmp/ship-srv.log 2>&1 & echo $! > /tmp/ship-srv.pid)
  sleep 1
  BASE=http://127.0.0.1:8099/ node tests/check-theme-flash.js || { echo "GATE FAILED: theme flash"; FAILED=1; }
  BASE=http://127.0.0.1:8099/ node tests/check-lsw.js || { echo "GATE FAILED: language switcher"; FAILED=1; }
  kill $(cat /tmp/ship-srv.pid) 2>/dev/null || true
  if [ "$FAILED" != "0" ]; then echo "SHIP BLOCKED: a gate failed. Nothing was deployed."; exit 1; fi
else
  echo "gates skipped (SKIP_GATES=1): they must have just passed in this session"
fi
echo "GATES PASSED"
[ "${1:-}" = "--gates" ] && exit 0
# Every shipped .js must parse before anything is staged. A file with a syntax error sits on main silently and
# its first symptom is a failure that looks like something else: the service worker shipped this way today and
# its only symptom was "ServiceWorker script evaluation failed" behind a swallowed catch.
PARSE_BAD=0
while IFS= read -r f; do node --check "$f" >/dev/null 2>&1 || { echo "PARSE FAIL: $f"; PARSE_BAD=1; }; done < <(find public functions -name '*.js' -not -path '*/i18n/*')
[ "$PARSE_BAD" = "0" ] || { echo "SHIP BLOCKED: a shipped script does not parse."; exit 1; }
echo "every shipped script parses"
NOW_HASH=$(tree_hash)
for pair in "A:$STAMP_A" "B:$STAMP_B"; do
  name=${pair%%:*}; f=${pair#*:}
  if [ ! -f "$f" ]; then echo "SHIP BLOCKED: gate half $name has no stamp. Run --gates-a and --gates-b first."; exit 1; fi
  if [ "$(cat "$f")" != "$NOW_HASH" ]; then
    echo "SHIP BLOCKED: the tree changed after gate half $name (stamp $(cat "$f"), now $NOW_HASH). Re-run the gates."
    exit 1
  fi
done
echo "both gate halves passed on this exact tree: $NOW_HASH"
if [ -f "$STAMP_RED" ] && [ "$(cut -d" " -f1 "$STAMP_RED")" = "$NOW_HASH" ]; then
  echo "SHIPPING WITH AN ALLOWED RED GATE: $(cut -d" " -f2- "$STAMP_RED")"
fi
CUR=$(grep -o 'forge-v[0-9]*' public/sw.js | head -1); CUR_N=${CUR#forge-v}
# The cache counter has to move forward, and this is checked against live rather than trusted. It was silently
# ten builds behind once (tree at v121, live at v132), so the bump produced v122 and the build id stopped meaning
# "which build is live" - the same class as a splash hold nobody can see. Refuse, and print both numbers.
LIVE_ID=$(curl -sf --max-time 10 "https://aethonforge.pages.dev/sw.js" | grep -o 'forge-v[0-9]*' | head -1 || true)
if [ -z "$LIVE_ID" ]; then
  echo "WARNING: could not read the live build id, so the cache counter was not checked against it."
else
  LIVE_N=${LIVE_ID#forge-v}
  if [ "$CUR_N" -lt "$LIVE_N" ]; then
    echo "SHIP BLOCKED: the tree's cache counter is $CUR but live is $LIVE_ID."
    echo "A counter below live makes the next build id a number that no longer means newer. Set public/sw.js to $LIVE_ID (and the build meta to match), then ship."
    exit 1
  fi
  echo "cache counter: tree $CUR vs live $LIVE_ID, so the bump moves forward"
fi
N=$(( CUR_N + 1 )); NEW="forge-v$N"
sed -i "s/$CUR/$NEW/" public/sw.js || { echo "could not bump $CUR"; exit 1; }
# the build stamp is written from the build id, never typed: one source, the same one the cache name uses
sed -i "s|<meta name=\"build\" content=\"[^\"]*\">|<meta name=\"build\" content=\"$NEW\">|" public/index.html || { echo "could not write the build stamp"; exit 1; }
grep -q "name=\"build\" content=\"$NEW\"" public/index.html || { echo "build stamp not written"; exit 1; }
grep -q "$NEW" public/sw.js || { echo "sw bump not applied"; exit 1; }
STAGE=/tmp/forge/live-deploy
rm -rf "$STAGE" && mkdir -p "$STAGE" || exit 1
cp -r public functions wrangler.toml "$STAGE"/ || exit 1
grep -q "$NEW" "$STAGE/public/sw.js" || { echo "staged sw is stale"; exit 1; }
# The bytes published must be the bytes the gates hashed. Staging is a copy, and a copy can drift from
# what was gated (a file touched after the stamps were written, a partial write, an editor autosave).
# REDLINE's shape was a gate that validated one build and shipped another; this is the same family, so
# the staged tree is hashed and compared before anything is uploaded.
stage_hash(){ { cd "$STAGE" && find public functions -type f ! -name sw.js ! -name index.html -print0 2>/dev/null | sort -z | xargs -0 sha256sum;
  sed "s/forge-v[0-9]*/forge-vX/g" public/sw.js | sha256sum
  sed "s/forge-v[0-9]*/forge-vX/g" public/index.html | sha256sum; sha256sum wrangler.toml; } | sha256sum | cut -d" " -f1; }
STAGED_HASH=$(stage_hash)
if [ "$STAGED_HASH" != "$NOW_HASH" ]; then
  echo "SHIP BLOCKED: the staged tree ($STAGED_HASH) is not the tree the gates hashed ($NOW_HASH). Nothing was uploaded."
  exit 1
fi
echo "staged tree matches the gated tree: $STAGED_HASH"
echo "cache version: $NEW (staged)"
cd "$STAGE" || exit 1
CLOUDFLARE_API_TOKEN=$(cat /home/sandbox/.vault/cloudflare-pages-token-aethon-pages-deploy-b80b35/password) \
CLOUDFLARE_ACCOUNT_ID=958e5017e0e74e6858938ea978382ae9 \
npx wrangler pages deploy public --project-name aethonforge --commit-dirty=true || { echo "DEPLOY FAILED"; exit 1; }
sleep 6
LIVE=$(curl -s "https://aethonforge.pages.dev/sw.js" | grep -o 'forge-v[0-9]*' | head -1)
echo "live serves: $LIVE (expected $NEW)"
[ "$LIVE" = "$NEW" ] || { echo "LIVE MISMATCH"; exit 1; }
# post-deploy interaction check against the live build: launch film, sign-in panel, builder
cd /tmp/forge/site-preview || exit 1
bash scripts/verify-live.sh || { echo "LIVE CONTENT VERIFICATION FAILED"; exit 1; }
if ! node tests/check-open-layer.js "https://aethonforge.pages.dev/"; then echo "LIVE OPENING LAYER CHECK FAILED after deploy"; exit 1; fi
if ! node tests/check-offline-dict.js "https://aethonforge.pages.dev/"; then echo "LIVE OFFLINE DICTIONARY CHECK FAILED after deploy"; exit 1; fi
if ! BASE="https://aethonforge.pages.dev/" node tests/check-interactions.js; then echo "LIVE INTERACTION CHECK FAILED after deploy"; exit 1; fi
cd "$STAGE/public" && rm -f /downloads/forge-site.zip && zip -qr /downloads/forge-site.zip .
# Cloudflare Pages answers /index.html with a 308. cache.addAll rejects on any entry that is not a usable 2xx, so one
# redirecting path in the precache list makes the whole install fail silently: the old worker stays in control and every
# deploy looks correct on the server. Every precache entry is fetched and must be a 2xx.
PRECACHE_BAD=0
for u in $(grep -o '"/[^"]*"' "$OLDPWD/public/sw.js" | tr -d '"' | grep -E '^/$|\.' | sort -u); do
  code=$(curl -s -o /dev/null -w '%{http_code}' "https://aethonforge.pages.dev$u")
  case "$code" in 2*) ;; *) echo "PRECACHE 3xx/non-2xx: $code $u - the service worker install would fail"; PRECACHE_BAD=1;; esac
done
[ "$PRECACHE_BAD" = "0" ] || { echo "LIVE PRECACHE CHECK FAILED after deploy"; exit 1; }
echo "every precache entry answers 2xx"
echo "SHIPPED $NEW"
# health must answer JSON with the build id this deploy just published
HEALTH=$(curl -s -w '\n%{http_code}' https://aethonforge.pages.dev/api/health)
HBODY=$(echo "$HEALTH" | head -1); HCODE=$(echo "$HEALTH" | tail -1)
case "$HBODY" in
  *'"service":"forge"'*) ;;
  *) echo "HEALTH CHECK FAILED: /api/health did not return JSON ($HCODE: ${HBODY:0:80})"; exit 1;;
esac
case "$HBODY" in
  *"\"build\":\"${NEW#forge-}\""*) echo "health: $HBODY ($HCODE)";;
  *) echo "HEALTH CHECK FAILED: build id in /api/health does not match $NEW ($HBODY)"; exit 1;;
esac
# the AI route must answer JSON from the deployed functions, not the SPA's HTML
AIST=$(curl -s -w '\n%{http_code}' https://aethonforge.pages.dev/api/ai-status)
AIBODY=$(echo "$AIST" | head -1); AICODE=$(echo "$AIST" | tail -1)
case "$AIBODY" in
  *'"ok":true'*'"backends":'*) echo "ai-status: $AIBODY ($AICODE)";;
  *) echo "AI-STATUS CHECK FAILED: /api/ai-status did not return JSON ($AICODE: ${AIBODY:0:80})"; exit 1;;
esac
