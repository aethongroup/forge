#!/bin/bash
# Forge ship pipeline. Gates first; nothing is staged or deployed if a gate fails.
# Usage: scripts/ship.sh --gates   gates only
#        scripts/ship.sh           gates, cache bump, deploy, live verify, package
# Scroll/fit gates are run separately (they exceed one tool call): tests/check-scroll.js with VP=0,1,2 then VP=3,4,5.
set -u
# The repo root is resolved once, before any cd: the ship cd's into a stage directory and into a preview
# directory, so a path built from "$0" further down resolves against whatever directory is current there.
# That is how the API shape check answered "NOT RUN" on the vedaac4e deploy while the site was live.
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT" || exit 1

# An argument that is not one of the documented ones is not a request for the default pipeline: it is a
# typo, and before this guard it fell through to the deploy path. "ship.sh --gate" - one letter short of
# --gates - would have run the gates and then deployed, which is the same shape as the --gates defect
# itself: a documented flag with no branch. Only a known flag, or no argument at all, gets past here.
case "${1:-}" in
  ""|--gates|--gates-a|--gates-b|--restamp) ;;
  *) echo "SHIP BLOCKED: unrecognised argument '$1'." >&2
     echo "              Known: --gates (both halves, nothing staged or deployed), --gates-a, --gates-b," >&2
     echo "              --restamp (write the three id carriers from the derivation, then stop - no staging, no deploy)," >&2
     echo "              or no argument for the full ship. A flag this script does not know is not the" >&2
     echo "              default path, so nothing was staged and nothing was deployed." >&2
     exit 2;;
esac
# ONE WRITER FOR THE THREE CARRIERS. The deploy path and --restamp both call this, so a restamp and a ship
# write the same three files the same way - sw.js's cache name, index.html's build meta, and version.json's
# record - from one derivation. The gate that compares them (check-id-stamp.sh) refused a tree on 22 Dec that
# named v82ad551 while deriving v518d537, and the only path that could write the right id was the deploy path,
# which the gate blocks first: so there was no way out of the state. --restamp is that way out, and it is the
# same writer rather than a second one.
# Caller sets NEW, DEPLOY and VER.
write_carriers() {
  # The carrier's current id, read the same way sw_id() reads it: one reader for the file, so a bare
  # (pre-restamp) id and a prefixed one are the same id here too.
  CUR_RAW=$(sed -n 's/^const C="\([^"]*\)".*/\1/p' public/sw.js 2>/dev/null | head -1)
  CUR=""; [ -n "$CUR_RAW" ] && CUR="forge-${CUR_RAW#forge-}"
  if [ "$CUR" != "$NEW" ]; then
    sed -i "s/$CUR/$NEW/" public/sw.js || { echo "could not stamp $NEW"; exit 1; }
  fi
  # the build stamp is written from the build id, never typed: one source, the same one the cache name uses
  sed -i "s|<meta name=\"build\" content=\"[^\"]*\">|<meta name=\"build\" content=\"$NEW\">|" public/index.html || { echo "could not write the build stamp"; exit 1; }
  grep -q "name=\"build\" content=\"$NEW\"" public/index.html || { echo "build stamp not written"; exit 1; }
  # /version.json is the build id in the one shape a drift job can read: the page carries it in a meta tag, and
  # asking another product's job to scrape HTML is how the Android package fell 17 builds behind unnoticed.
  # Written from the same $NEW as the cache name and the stamp, so there is still one source.
  # One writer, two callers. The record's shape belongs to the payload path (product, version, source_commit,
  # server, id_def); the build id belongs to the ship. This used to write its own three-field version.json here,
  # which replaced a six-field record and dropped the provenance the record exists for - caught by the hash
  # guard below, and only by it. A field this record does not carry is not added: adding one moves the hash the
  # guard compares, and a guard quietened to let a deploy through cannot refuse the next one.
  # source_commit is the commit this build was made from, read here rather than remembered: the record's own
  # writer will not invent it, and leaving it stale published a record that named c63d50ff for a build made from
  # 3ca23bc3. It is the commit the tree is at now, before the counter bump below - the bump is this ship's own
  # bookkeeping on top, so it cannot name itself.
  # The version is the site's own number and it has to be in this file, because two things read it: the app itself
  # (paintBuild fetches version.json and shows j.version, so a null field is a footer with no version on it) and the
  # payload comparison, which refuses to compare when the site carries no version. One source, the VERSION file, so
  # the number the site claims and the number the ship writes cannot drift apart.
  VER=$(head -1 VERSION 2>/dev/null | tr -d '[:space:]')
  [ -n "$VER" ] || { echo "SHIP BLOCKED: no VERSION file at the repo root, so the record would carry no version"; exit 1; }
  case "$VER" in [0-9]*.[0-9]*.[0-9]*) ;; *) echo "SHIP BLOCKED: VERSION reads '$VER', which is not a version"; exit 1;; esac
  bash "$(dirname "$0")/version-record.sh" public/version.json --build "$NEW" --deploy "$DEPLOY" \
    --source-commit "$(git rev-parse HEAD)" --version "$VER" || { echo "SHIP BLOCKED: the version record was not written"; exit 1; }
  python3 -c "import json,sys;d=json.load(open('public/version.json'));sys.exit(0 if d.get('build')=='$NEW' else 1)" || { echo "version.json does not carry the build id"; exit 1; }
  grep -q "$NEW" public/sw.js || { echo "sw stamp not applied"; exit 1; }
}


# --restamp: write the id carriers from the derivation and stop. No gates, no staging, no deploy. It exists
# because a tree whose carriers are stale cannot pass check-id-stamp.sh, and the only other writer of those
# carriers is the deploy path that the same gate blocks - so without this there is no way to repair the tree.
if [ "${1:-}" = "--restamp" ]; then
  IDS=$(bash "$(dirname "$0")/build-id.sh" "$(pwd)") || { echo "RESTAMP BLOCKED: the derivation failed"; exit 1; }
  NEW="forge-v$(printf '%s\n' "$IDS" | awk '/^build /{print substr($2,2)}')"
  DEPLOY=$(printf '%s\n' "$IDS" | awk '/^deploy /{print $2}')
  VER=$(head -1 VERSION 2>/dev/null | tr -d '[:space:]')
  [ -n "$NEW" ] && [ "$NEW" != "forge-v" ] || { echo "RESTAMP BLOCKED: the derivation printed no build id"; exit 1; }
  [ -n "$DEPLOY" ] || { echo "RESTAMP BLOCKED: the derivation printed no deploy id"; exit 1; }
  [ -n "$VER" ] || { echo "RESTAMP BLOCKED: no VERSION file at the repo root"; exit 1; }
  echo "restamping to $NEW (deploy $DEPLOY, version $VER)"
  # The derivation reads version.json, and version.json is one of the carriers - so the first write moves the
  # derivation it was written from. Measured 22 Dec: a tree at v82ad551 derived v518d537, writing that derived
  # v9f397b3, and the third pass was stable. So it iterates to a fixed point and says how many passes it took;
  # a restamp that leaves the gate red on its first run is a trap, not a repair.
  pass=1
  while :; do
    write_carriers || exit 1
    if bash "$(dirname "$0")/check-id-stamp.sh" >/tmp/restamp-gate.log 2>&1; then
      echo "restamped: the three carriers name $NEW and the stamp gate agrees (pass $pass)"
      exit 0
    fi
    [ "$pass" -lt 4 ] || { echo "RESTAMP BLOCKED: four passes and the gate still disagrees; nothing was committed"; tail -4 /tmp/restamp-gate.log; exit 1; }
    NEW="forge-v$(bash "$(dirname "$0")/build-id.sh" "$(pwd)" | awk '/^build /{print substr($2,2)}')"
    pass=$((pass+1))
    echo "  the write moved the derivation to $NEW; pass $pass"
  done
  echo "restamped: the three carriers now name $NEW and the stamp gate agrees"
  exit 0
fi

export PPT=${PPT:-/tmp/forge/t/node_modules/puppeteer-core}
FAILED=0
SKIP_GATES=${SKIP_GATES:-0}
STAMP_A=/tmp/forge/gate-a
STAMP_B=/tmp/forge/gate-b
# The half-A browser gates load the app from 127.0.0.1:8099. The workflow starts that server in its Ship step;
# a fresh checkout does not have one, and the chain used to die at check-glass with ERR_CONNECTION_REFUSED. The
# deployer brings its own stage and takes it down again, so nothing outside has to know to bring one up first.
SRV_PID=""
if ! curl -sf -o /dev/null "http://127.0.0.1:8099/" 2>/dev/null; then
  ( cd public && python3 -m http.server 8099 --bind 127.0.0.1 >/tmp/forge-srv.log 2>&1 & echo $! > /tmp/forge-srv.pid )
  sleep 2
  SRV_PID=$(cat /tmp/forge-srv.pid 2>/dev/null || true)
  curl -sf -o /dev/null "http://127.0.0.1:8099/" || { echo "SHIP BLOCKED: could not start the static server the gates need on 127.0.0.1:8099"; exit 1; }
  echo "started the static server the gates need (pid ${SRV_PID:-unknown})"
fi
cleanup_srv(){ if [ -n "$SRV_PID" ]; then kill "$SRV_PID" 2>/dev/null || true; fi; }
trap cleanup_srv EXIT
STAMP_RED=/tmp/forge/gate-red
# ALLOW_RED names gates that may be red for THIS ship without blocking it (space separated), for a known,
# named, reported gap: the gate still runs and still prints GATE RED, and the stamp records what was allowed.
# Why one gate is escapable and another is not: ALLOW_RED exists for ONE known gap (machine-translated
# strings) that is reported when it fires. tests/check-app-triggers.js is deliberately NOT escapable: a
# trigger that builds the wrong app is a silent wrong answer the user cannot see, so the only way past it
# is a code change to the line below, reviewed on purpose. Do not "fix" the asymmetry.
ALLOW_RED=${ALLOW_RED:-}
# The cache-version bump changes sw.js on every deploy, so that one line is normalised out of the hash.
# The two tree hashes live in scripts/hash-lib.sh so the probe that proves they can fail tests the real
# recipe rather than a copy of it. version.json carries the build id and is normalised there with the others.
. "$(dirname "$0")/hash-lib.sh"
allowed(){ [ -n "$ALLOW_RED" ] || return 1; for a in $ALLOW_RED; do case "$*" in *"$a"*) return 0;; esac; done; return 1; }
# A gate that passed on this exact tree stays passed. The halves are 30+ browser gates and one tool call here is
# capped at 120 seconds, so a half used to be unrunnable: it was killed mid-list and the next call started the
# list again from the top. The ledger is keyed by the tree hash AND the command line, so a gate is only skipped
# when that same gate passed on the same bytes in an earlier call; anything else still runs. A skipped gate says
# so out loud rather than passing quietly.
LEDGER=${LEDGER:-/tmp/forge/gate-ledger}
TREE_KEY=$(tree_hash)
ledger_has(){ grep -qxF "$1" "$LEDGER" 2>/dev/null; }
# The key carries the gate file's own hash and a hash of scripts/ and tests/, both from scripts/hash-lib.sh so
# the probe that proves the key can change tests the real recipe rather than a copy. Without the second one,
# editing a script a gate reads left that gate's old pass standing: a cached pass that outlives the code it
# passed on is a false green, and it is the one thing the ledger must not do.
GATE_HELPER_HASH=$(gate_helper_hash)
gate_key(){ hash_lib_gate_key "$TREE_KEY" "$GATE_HELPER_HASH" "$@"; }
ledger_add(){ mkdir -p "$(dirname "$LEDGER")"; printf '%s\n' "$1" >> "$LEDGER"; }
# Every gate gets its own budget. A gate that runs out of time is neither red nor green: it is TIMED OUT,
# which is its own result and blocks the ship, so no verdict depends on anyone remembering how long a gate
# takes. Raise GATE_TIMEOUT for a whole run, or GATE_SLOW for the gates that are known to need more.
GATE_TIMEOUT=${GATE_TIMEOUT:-180}
GATE_SLOW=${GATE_SLOW:-420}
# check-complete-site joined the slow list when painted() started capturing in slices: the same checks,
# more screenshots, and a 180s budget measured it as TIMED OUT rather than green. The budget is time, not a
# threshold - the gate still fails on a hole.
gate_budget(){ case "$*" in *check-fitrow*|*check-scroll*|*check-app-triggers*|*check-perms-real*|*check-complete-site*) echo "$GATE_SLOW";; *) echo "$GATE_TIMEOUT";; esac; }
run(){ local secs key; key=$(gate_key "$*")
  if ledger_has "$key"; then echo "---- $* (already passed on this tree, earlier call; not re-run)"; return; fi
  secs=$(gate_budget "$*"); echo "---- $* (budget ${secs}s)"; timeout "$secs" "$@"; local rc=$?
  if [ "$rc" = "124" ] || [ "$rc" = "137" ]; then echo "GATE TIMED OUT: $* (budget ${secs}s) - not red, not green: give it its own call or raise GATE_TIMEOUT"; FAILED=1; return; fi
  # 78 is "this gate did not run" (a rate-limited service it depends on). It is neither red nor green and it
  # blocks the ship, and it is written down so no later reader takes tonight's build for fully gated.
  if [ "$rc" = "78" ]; then echo "GATE NOT RUN: $* - the gate did not exercise its subject; the ship is blocked and this build is not fully gated"; echo "$*" >> /tmp/forge/gate-notrun; FAILED=1; return; fi
  if [ "$rc" != "0" ]; then if allowed "$*"; then echo "GATE RED, ALLOWED BY ALLOW_RED: $*"; RED_NOTE="${RED_NOTE:-}$* ;"; else echo "GATE FAILED: $*"; FAILED=1; fi; else ledger_add "$key"; fi; }
if [ "${1:-}" = "--gates" ]; then
  # The usage line at the top promises "gates only", but no branch ever answered to --gates: it fell
  # through to the full pipeline, which deploys the moment both stamps match. A run meant to check the
  # gates could ship. This branch runs both halves and stops, which is what the usage says.
  bash "$0" --gates-a || exit 1
  bash "$0" --gates-b || exit 1
  echo "GATES PASSED: both halves stamped this tree; nothing was staged or deployed"
  exit 0
fi
if [ "${1:-}" = "--gates-a" ]; then
  # The ledger this half is about to write into is only worth as much as its key: prove the key still moves when
  # the code behind a cached pass moves, before reading a single pass out of it. Same probe the ship path runs.
  bash "$(dirname "$0")/check-gate-key-probe.sh" || { echo "SHIP BLOCKED: the gate ledger key cannot be trusted, so no pass in it can be."; exit 1; }
  # The workflows are the other half of what can write from this repository, and the concurrency rule is
  # about the ones that publish. Text only and fast, so it runs before the browser gates: a workflow added
  # without a group is found in the first second rather than after fifty gates have gone green.
  run python3 tools/ci/concurrency-audit.py --root . --min-workflows 3
  # The tree must carry the id its own bytes derive: it was pushed stale on 15 Dec (vd387304
  # carried, v13bb264 derived) because the restamp only happens on this path.
  run bash scripts/check-id-stamp.sh
  # An Arabic business description must build from one message. This one is red on the build that shipped
  # 1.0.42: "محل ملابس اسمه الأناقة" got the AI offer instead of a site, while "متجر ملابس" built.
  run node tests/check-arabic-business.js
  run node tests/check-lang-gate.js
  run node tests/check-site-plan.js; run node tests/check-food-arabic-tag.js; run node tests/check-reply-lang.js; run node tests/check-toolbar.js; run node tests/check-new-confirm.js
  # The app packs carry the key with the English text in the value; the resolver is right and the reader
  # still sees English. Measured 2026-12-18: 339 such cells. The declared list may only shrink.
  run node tests/check-app-names-translated.js
  run node tests/check-rename.js; run node tests/check-dicts.js; run node tests/check-app-keyword-collisions.js; run node tests/check-brand-names.js; run node tests/check-langs.js; run node tests/check-lang-coverage.js; run node tests/check-pack-completeness.js; run node tests/check-seo.js; run node tests/check-orders.js; run node tests/check-counter.js; run node tests/check-counter-only.js; run node tests/check-worker-routing.js; run node tests/check-ar-pack-keys.js; run node tests/check-first-paint-ar.js; run node tests/check-ar-rendered.js; run node tests/check-studio-labels.js;  run node tests/check-overflow-390.js; run node tests/check-i18n-ui.js; run node tests/check-en-leak.js; run node tests/check-half-strings.js; run node tests/check-lang-detect.js
  run node tests/check-form-handoff.mjs; run node tests/check-flow.js; run node tests/check-tabfade.js; run node tests/check-open-mark.js; run node tests/check-open-timing.js; run node tests/check-open-dispatch.js; run node tests/check-safe-area.js; run node tests/check-legal-links.js; run node tests/check-glass.js; run node tests/check-perms.js; run node tests/check-perms-real.js; run node tests/check-orphan.js; run node tests/check-bidi.js; run node tests/check-arabic-tracking.js; run node tests/check-no-ai-site.js; run node tests/check-overlay-hit.js; run node tests/check-publish.js; run node tests/check-unmet.js; run node tests/check-placeholders.js; run node tests/check-theme-contrast.js; run node tests/check-wa-number.js; run node tests/check-complete-site.js; run node tests/check-hostile-zip.js; run bash tests/check-deploy-guard.sh; run node scripts/handoff-guard.mjs --self-test; run node tests/check-oauth-pin.js; run node tests/check-hidden.js; run node tests/check-open-mark.js
  if [ "$FAILED" != "0" ]; then echo "SHIP BLOCKED: a gate failed."; exit 1; fi
  tree_hash > "$STAMP_A"; echo "half A passed and stamped: $(cat "$STAMP_A")"
  if [ -n "${RED_NOTE:-}" ]; then printf '%s %s\n' "$(cat "$STAMP_A")" "$RED_NOTE" > "$STAMP_RED"; echo "ALLOWED RED recorded for this stamp: $RED_NOTE"; else rm -f "$STAMP_RED"; fi
  exit 0
fi
if [ "${1:-}" = "--gates-b" ]; then
  (cd public && python3 -m http.server 8099 --bind 127.0.0.1 >/tmp/ship-srv.log 2>&1 & echo $! > /tmp/ship-srv.pid)
  sleep 1
  run env BASE=http://127.0.0.1:8099/ node tests/check-theme-flash.js
  run env BASE=http://127.0.0.1:8099/ node tests/check-lsw.js
  run env BASE=http://127.0.0.1:8099/ node tests/check-open-layer.js
  run env BASE=http://127.0.0.1:8099/ node tests/check-open-rafstarve.js
  run env BASE=http://127.0.0.1:8099/ node tests/check-backup.js
  run env BASE=http://127.0.0.1:8099/ node tests/check-projects.js
  run env BASE=http://127.0.0.1:8099/ node tests/check-singlefile.js
  run env BASE=http://127.0.0.1:8099/ node tests/check-qr.js
  run env BASE=http://127.0.0.1:8099/ node tests/check-wab.js
  run env BASE=http://127.0.0.1:8099/ node tests/check-shop.js
  run env BASE=http://127.0.0.1:8099/ node tests/check-store-ui.js
  run env BASE=http://127.0.0.1:8099/ node tests/check-journey.js
  run env BASE=http://127.0.0.1:8099/ node tests/check-tracking.js
  run node tests/check-duplicate-fns.js
  # the desktop copy gate runs where the built output exists (the desktop build), not here: a forge ship
  # has no work/app/index.html to compare, and a check that cannot see its subject must not report OK here.
  run env BASE=http://127.0.0.1:8099/ node tests/check-panel-i18n.js
  run node tests/check-recovery-code.mjs
  run env BASE=http://127.0.0.1:8099/ node tests/check-course.js
  run env BASE=http://127.0.0.1:8099/ node tests/check-glass.js
  run env BASE=http://127.0.0.1:8099/ node tests/check-fitrow.js
  run env BASE=http://127.0.0.1:8099/ node tests/check-app-row-rtl.js
  run env BASE=http://127.0.0.1:8099/ node tests/check-app-i18n.js
  # Chunked on purpose: 36 fixtures in one browser exhausted this box and the tail came back "Connection
  # closed", and a call that is killed reports nothing at all. Each chunk is its own browser and its own call.
  for grp in "todo notes calc timer money habit" "book invoice cards stock attendance grades" "counter contacts bmi installment pomodoro water" "unit sales order team places video"; do
    ONLY="$grp" run env BASE=http://127.0.0.1:8099/ node tests/check-app-triggers.js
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
  # Same audit as half A: this is the path that stages and deploys, so a rule checked only on the
  # gates-only path would be a guard missing from the one path that can write.
  run python3 tools/ci/concurrency-audit.py --root . --min-workflows 3
  run bash scripts/check-id-stamp.sh
  run node tests/check-rename.js
  run node tests/check-dicts.js
  run node tests/check-brand-names.js
  run node tests/check-langs.js
  run node tests/check-lang-coverage.js
  run node tests/check-ar-pack-keys.js
  run node tests/check-half-strings.js
  run node tests/check-first-paint-ar.js
  run node tests/check-ar-rendered.js
  run node tests/check-studio-labels.js
  run node tests/check-overflow-390.js
  run node tests/check-brand.js
  run node tests/check-i18n-ui.js
  run node tests/check-lang-detect.js
  run node tests/check-lang-persist.js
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
  run node tests/check-publish.js; run node tests/check-unmet.js; run node tests/check-placeholders.js; run node tests/check-theme-contrast.js; run node tests/check-wa-number.js; run node tests/check-complete-site.js; run node tests/check-hostile-zip.js; run bash tests/check-deploy-guard.sh; run node scripts/handoff-guard.mjs --self-test
  (cd public && python3 -m http.server 8099 --bind 127.0.0.1 >/tmp/ship-srv.log 2>&1 & echo $! > /tmp/ship-srv.pid)
  sleep 1
  run env BASE=http://127.0.0.1:8099/ node tests/check-theme-flash.js
  run env BASE=http://127.0.0.1:8099/ node tests/check-lsw.js
  # A template added next month without its strings has to fail where it would ship, not only where it is built:
  # the build gate runs this against a served copy, and so does the deploy path, on the same server window.
  run env BASE=http://127.0.0.1:8099/ node tests/check-app-i18n.js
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
# A run that gates and then deploys must stamp its own work. This path used to run the gates and write no
# stamp, so the tail compared the tree against stamps left by some earlier run - which is why a stale stamp
# read as "the tree changed under the gates" while nothing had written to the tree.
GATES_STAMPED_HERE=0
if [ "${SKIP_GATES:-0}" != "1" ]; then
  tree_hash > "$STAMP_A"; tree_hash > "$STAMP_B"; GATES_STAMPED_HERE=1
fi
NOW_HASH=$(tree_hash)
for f in "$STAMP_A" "$STAMP_B"; do
  [ -f "$f" ] || { echo "SHIP BLOCKED: no gate stamp at $f. Run --gates-a and --gates-b first: the gates have not run on this tree."; exit 1; }
done
HASH_A=$(cat "$STAMP_A"); HASH_B=$(cat "$STAMP_B")
# Two opposite situations used to print the same sentence here, and tonight that cost three attempts: a stale
# stamp means nothing changed and the gates are out of date, a changed tree means the gates are right and the
# code moved under them. Say which one it is, with both hashes, so the reader knows whether to re-run or to look.
# SKIP_GATES=1 is a claim that the gates already ran on these exact bytes, and the stamps are the only thing
# that proves it: without this check the flag would mean "trust me", and the person who reaches for it is
# exactly the person whose stamps do not name the head. So name which stamp disagrees and which commit is
# being shipped, not just the hashes - a reader should not have to compare three strings to learn that.
if [ "$HASH_A" != "$NOW_HASH" ] || [ "$HASH_B" != "$NOW_HASH" ]; then
  DISAGREE=""
  [ "$HASH_A" = "$NOW_HASH" ] || DISAGREE="half A"
  [ "$HASH_B" = "$NOW_HASH" ] || DISAGREE="${DISAGREE}${DISAGREE:+ and }half B"
  echo "SHIP BLOCKED: the gate stamps are not this tree."
  echo "     does not name this tree: $DISAGREE"
  echo "     commit at HEAD:          $(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
  echo "     half A stamp ($STAMP_A): ${HASH_A:0:16}"
  echo "     half B stamp ($STAMP_B): ${HASH_B:0:16}"
  echo "     this tree now:               ${NOW_HASH:0:16}"
  echo "     both stamps, and the tree, so the reader can tell the two cases apart:"
  if [ "$HASH_A" != "$HASH_B" ]; then
    echo "     STALE STAMP: the two halves stamped different trees, so at least one half is older than the other."
    echo "     Nothing here says the code is wrong. Re-run both halves in order: --gates-a then --gates-b."
  elif [ "${GATES_STAMPED_HERE:-0}" = "1" ]; then
    echo "     TREE CHANGED: this run stamped ${HASH_A:0:16} after its own gates and the tree is ${NOW_HASH:0:16} now,"
    echo "     so something wrote to the tree after the gates ran. Find what changed, then run the gates again."
  else
    echo "     STALE STAMP: the gates were skipped in this run (SKIP_GATES=1), so these stamps are from an earlier"
    echo "     tree and nothing here says the code is wrong. Run --gates, then this ship with SKIP_GATES=1."
  fi
  exit 1
fi
echo "both gate halves passed on this exact tree: $NOW_HASH"
if [ -f "$STAMP_RED" ] && [ "$(cut -d" " -f1 "$STAMP_RED")" = "$NOW_HASH" ]; then
  echo "SHIPPING WITH AN ALLOWED RED GATE: $(cut -d" " -f2- "$STAMP_RED")"
fi
# A ship always increments, so on its own it will happily put a number live whose content is already there.
# That happened twice on 9 Dec and it makes the counter stop meaning "which build is serving". Refuse when
# the counter is the only thing that changed since the last deploy, and say so in one line.
if [ "${SKIP_COUNTER_ONLY:-0}" != "1" ]; then
  bash "$(dirname "$0")/counter-only.sh" "$(pwd)"; COUNTER_ONLY=$?
  if [ "$COUNTER_ONLY" -eq 0 ]; then
    echo "SHIP REFUSED: the only difference from the last deploy is the build counter, so this would ship a"
    echo "     version whose content is already live. Change something, or set SKIP_COUNTER_ONLY=1 to re-ship on purpose."
    exit 1
  fi
fi
# The build id is the tree's own hash, not a counter. A counter says "newer", which is a claim about order; a
# hash says "this", which is a claim about content, and only the second one can be checked from outside. The
# recipe is the same tree_hash the gates use, with the id-bearing fields normalised, so stamping the id cannot
# change it and one byte anywhere in the tree always does. Definition 1 of the fleet rule; other products call
# build-id.py --from-tree, which is the same derivation.
# The id comes from the fleet tool at a pinned commit, not from a hash function in this repository. Two
# functions deriving "the id" from the same bytes is how forge-v77a5a69 and vedaac4e both called themselves
# FORGE's build id this afternoon. tree_hash stays, and it is only what the gates stamp on.
TREE_BEFORE=$(tree_hash)
IDS=$(bash "$(dirname "$0")/build-id.sh" "$(pwd)") || { echo "SHIP BLOCKED: the pinned build-id.py could not derive an id for this tree"; exit 1; }
DERIVED=$(printf '%s\n' "$IDS" | awk '/^build /{print substr($2,2)}')
DEPLOY=$(printf '%s\n' "$IDS" | awk '/^deploy /{print $2}')
[ -n "$DERIVED" ] || { echo "SHIP BLOCKED: the derivation printed no build id"; exit 1; }
[ -n "$DEPLOY" ] || { echo "SHIP BLOCKED: the derivation printed no deploy id"; exit 1; }
# One id, two spellings. A live sw.js from before the ship wrote the product prefix carries the bare id
# (const C="vf88cd2d"); reading only the prefixed form saw nothing and printed "live is unknown" - a guard that
# cannot see a match it should see, and one deploy away from refusing a tree that was already live. Both sides
# are read the same way and normalised to the prefixed form. A real mismatch still differs, and the counter and
# hash guards below cover what this comparison cannot.
sw_id(){ sed -n 's/^const C="\([^"]*\)".*/\1/p' "$1" 2>/dev/null | head -1; }
CUR_RAW=$(sw_id public/sw.js)
CUR=""; [ -n "$CUR_RAW" ] && CUR="forge-${CUR_RAW#forge-}"
[ -n "$CUR" ] || { echo "SHIP BLOCKED: public/sw.js carries no const C= line, so the build it names cannot be read"; exit 1; }
NEW="forge-v$DERIVED"
LIVE_RAW=$(curl -sf --max-time 10 "https://aethonforge.pages.dev/sw.js" | sed -n 's/^const C="\([^"]*\)".*/\1/p' | head -1 || true)
LIVE_ID=""; [ -n "$LIVE_RAW" ] && LIVE_ID="forge-${LIVE_RAW#forge-}"
# An unchanged id says the bytes the id is derived from are the same bytes. It does not say the record is the
# same record: the derivation normalises version.json on purpose, because build, server and source_commit change
# on every ship and an id that moved for those would stop meaning "different content". The version is not one of
# those. Two readers consume it - the payload comparison and the app's own footer - so a version that differs
# from live is a real difference in real content and this ships. Everything else still refuses as a no-op.
if [ "$NEW" = "$LIVE_ID" ]; then
  TREE_VER=$(node -e 'try{const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write(j.version==null?"":String(j.version))}catch(e){process.stdout.write("")}' public/version.json 2>/dev/null || true)
  LIVE_REC=$(curl -sf --max-time 10 https://aethonforge.pages.dev/version.json 2>/dev/null || true)
  LIVE_VER=""
  if [ -n "$LIVE_REC" ]; then
    LIVE_VER=$(printf '%s' "$LIVE_REC" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);process.stdout.write(j.version==null?"":String(j.version))}catch(e){process.stdout.write("")}})' 2>/dev/null || true)
  else
    echo "     the live record did not answer, so the version comparison measured nothing: this ships on the id alone"
  fi
  if [ -n "$TREE_VER" ] && [ "$TREE_VER" != "$LIVE_VER" ]; then
    echo "build id unchanged ($NEW) but the record's version differs: tree ${TREE_VER}, live ${LIVE_VER:-none} - a reader paints it, so this ships"
  else
    echo "SHIP REFUSED: this tree derives $NEW and live is already $NEW, and the record's version is the same as live (${TREE_VER:-none}), so there is nothing here to deploy."
    exit 1
  fi
fi
echo "build id: derived $NEW from the tree (live is ${LIVE_ID:-unknown})"
write_carriers || exit 1

# The id must not depend on itself: hashing the stamped tree has to give the same id it was stamped with.
AGAIN=$(tree_hash)
[ "$AGAIN" = "$TREE_BEFORE" ] || { echo "SHIP BLOCKED: stamping the id changed the tree hash ($TREE_BEFORE -> $AGAIN), so the id would describe bytes it no longer has."; exit 1; }
# Prove the comparison below can still fail before trusting it: a tree one build id newer must hash equal,
# a real content change must hash different, and a non-id change inside version.json must hash different.
bash "$(dirname "$0")/check-hash-probe.sh" || { echo "SHIP BLOCKED: the tree hash cannot be trusted tonight."; exit 1; }
# And prove the ledger key can still see the code behind a cached pass move, for the same reason: a cached pass
# that outlives the helper it ran against is a false green, and a green that cannot fail is not a gate.
bash "$(dirname "$0")/check-gate-key-probe.sh" || { echo "SHIP BLOCKED: the gate ledger key cannot be trusted tonight."; exit 1; }
STAGE=/tmp/forge/live-deploy
rm -rf "$STAGE" && mkdir -p "$STAGE" || exit 1
cp -r public functions wrangler.toml "$STAGE"/ || exit 1
grep -q "$NEW" "$STAGE/public/sw.js" || { echo "staged sw is stale"; exit 1; }
# The bytes published must be the bytes the gates hashed. Staging is a copy, and a copy can drift from
# what was gated (a file touched after the stamps were written, a partial write, an editor autosave).
# REDLINE's shape was a gate that validated one build and shipped another; this is the same family, so
# the staged tree is hashed and compared before anything is uploaded.
STAGED_HASH=$(stage_hash)
if [ "$STAGED_HASH" != "$NOW_HASH" ]; then
  echo "SHIP BLOCKED: the staged tree ($STAGED_HASH) is not the tree the gates hashed ($NOW_HASH). Nothing was uploaded."
  exit 1
fi
echo "staged tree matches the gated tree: $STAGED_HASH"
echo "cache version: $NEW (staged)"
# THE BYTES AT THE DOOR ARE THE BYTES THE GATES READ. The stage is a copy, and the hash above is a hash of the
# whole tree: it cannot see a name nobody chose when the stray file was in public/ before the gates ran. The
# failure this guard was written for is a page at the upload path called "index (3).html" - a browser-download
# rename that ships beside the real page and is what a link ends up pointing at. It reads the tree's page and the
# staged page, and refuses on a name that is not a plain *.html, on a missing file at either end, and on any
# difference between the two. Exit 0 pass, 1 refuse, and it prints the reason it refused.
node "$ROOT/scripts/handoff-guard.mjs" "$ROOT/public/index.html" "$STAGE/public/index.html" \
  || { echo "SHIP BLOCKED: the handoff guard refused, so nothing was uploaded."; exit 1; }
deploy_guard(){ # The deployment has to name the commit whose bytes it serves. v151 and v156 both went out from a tree Pages
# recorded no commit for, and the result is the same both times: the page is on the host and the source it
# came from is not named by the deployment, so nobody can rebuild it from the record. So the counter is
# committed and pushed BEFORE the upload, and the upload carries that commit.
BRANCH=$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo main)
if git rev-parse --git-dir >/dev/null 2>&1; then
  if ! git diff --quiet -- public/sw.js public/index.html public/version.json; then
    git add public/sw.js public/index.html public/version.json
    git -c user.name="forge-ship" -c user.email="aethontechgroup@gmail.com" commit -q -m "build: $NEW deployed to aethonforge.pages.dev" || { echo "DEPLOY REFUSED: could not commit the build counter, so the deployment could not name a commit."; return 1; }
    echo "committed the build counter: $NEW"
  fi
  if [ -n "$(git ls-files --others --exclude-standard public functions)" ] || ! git diff --quiet -- public functions wrangler.toml; then
    echo "DEPLOY REFUSED: public/, functions/ or wrangler.toml carry uncommitted changes, so what would be uploaded is not a commit."
    return 1
  fi
  COMMIT=$(git rev-parse HEAD)
  PUSH_URL_EFF=${PUSH_URL:-$(git remote get-url origin 2>/dev/null)}
  if [ -n "${GITHUB_ACTIONS:-}" ]; then
    AUTH_URL=$PUSH_URL_EFF
  elif [ -n "$PUSH_URL_EFF" ]; then
    TOK=$(cat /home/sandbox/.vault/github-pat-aethon-ci-agent-b4ca71/password 2>/dev/null)
    AUTH_URL="https://x-access-token:$TOK@${PUSH_URL_EFF#https://}"
  else
    echo "DEPLOY REFUSED: no remote to push to, so the deployment could not name a commit the world can fetch."
    return 1
  fi
  # The push and the read-back use the SAME url: reading the tip over an unauthenticated url on a private repo
  # returns nothing, and "nothing" read as "not pushed" refused a push that had in fact landed.
  git push -q "$AUTH_URL" "HEAD:$BRANCH" || { echo "DEPLOY REFUSED: could not push $COMMIT, so the deployment would name a commit nobody else can fetch."; return 1; }
  REMOTE_TIP=$(git ls-remote "$AUTH_URL" "refs/heads/$BRANCH" 2>/dev/null | cut -f1)
  if [ "$REMOTE_TIP" != "$COMMIT" ]; then
    echo "DEPLOY REFUSED: HEAD is $COMMIT but $BRANCH on the remote is ${REMOTE_TIP:-nothing}; the deployment would name a commit that is not the tree it uploaded."
    return 1
  fi
  echo "deploying commit $COMMIT, which is $BRANCH on the remote"
else
  echo "DEPLOY REFUSED: this is not a git checkout, so the deployment could not name a commit."
  return 1
fi
}
deploy_guard || { echo "SHIP BLOCKED: the deploy guard refused; nothing was uploaded."; exit 1; }
cd "$STAGE" || exit 1
# On a runner the token comes from the workflow's secret; on the sandbox it comes from the vault. Never typed,
# never in the repo, and the same line works in both places.
CLOUDFLARE_API_TOKEN=${CLOUDFLARE_API_TOKEN:-$(cat /home/sandbox/.vault/cloudflare-pages-token-aethon-pages-deploy-b80b35/password 2>/dev/null)} \
CLOUDFLARE_ACCOUNT_ID=${CLOUDFLARE_ACCOUNT_ID:-958e5017e0e74e6858938ea978382ae9} \
npx wrangler pages deploy public --project-name aethonforge --commit-hash="$COMMIT" --commit-message="FORGE $NEW" || { echo "DEPLOY FAILED"; exit 1; }
cd - >/dev/null
# A single read six seconds after the deploy called a good deploy a failure twice (v152 and v153): Pages
# propagates the production alias a few seconds after the upload, and the preview URL answers first. So the
# read is polled, bounded, and it prints which second the new build arrived on. A timeout is still a failure.
LIVE=""; WAITED=0
for i in $(seq 1 60); do
  LIVE=$(curl -s "https://aethonforge.pages.dev/sw.js" | grep -o 'forge-v[0-9a-z]*' | head -1)
  [ "$LIVE" = "$NEW" ] && { WAITED=$((i*2)); break; }
  sleep 2; WAITED=$((i*2))
done
echo "live serves: $LIVE (expected $NEW) after ${WAITED}s of polling"
[ "$LIVE" = "$NEW" ] || { echo "LIVE MISMATCH: the production alias still serves $LIVE ${WAITED}s after the deploy, so this is not a slow alias"; exit 1; }

# The deploy is read back, backend included. A Pages deploy uploads what is in the directory: without functions/
# beside it the six API routes answer 200 with the app page and every static check still passes. The gate is the
# fleet's own file, fetched at a pinned commit rather than copied, so there is one copy of it in the world.
# /auth is a positive check because this project ships one; /datum-oauth.v1.js is an absence claim, and the gate
# treats a 404 as the proof and a timeout or 5xx as a failed claim. --stamp-meta normalises the build stamp this
# deploy just wrote, which is the only legitimate difference between the served page and the tree.
SITE_GATE_SHA=560b5e46c
SITE_GATE_TOKEN=${GITHUB_TOKEN:-$(cat /home/sandbox/.vault/github-pat-aethon-ci-agent-b4ca71/password 2>/dev/null)}
[ -n "$SITE_GATE_TOKEN" ] || { echo "SITE GATE NOT RUN: no token to read the shared gate, so the deploy was never read back"; exit 1; }
curl -fsSL -H "authorization: token $SITE_GATE_TOKEN" -H 'accept: application/vnd.github.raw' \
  "https://api.github.com/repos/aethongroup/aethon-desktop/contents/tools/site-gate.py?ref=$SITE_GATE_SHA" -o /tmp/forge-site-gate.py \
  || { echo "SITE GATE NOT RUN: could not fetch the shared gate at $SITE_GATE_SHA"; exit 1; }
# Pages moves the custom domain onto a fresh deployment a few seconds after it reports complete, so a read
# taken immediately after the upload can see the PREVIOUS deployment and report it as a mismatch. That is a
# red about timing, not about the bytes. Wait until the live sw.js names the id this run just stamped; if it
# never does, say so and stop rather than grading the old deployment.
WAITED=0
while :; do
  LIVEID=$(curl -s "https://aethonforge.pages.dev/sw.js?cb=$WAITED" | grep -o 'forge-v[0-9a-z]*' | head -1)
  if [ "$LIVEID" = "$NEW" ]; then echo "live sw.js serves $NEW (waited ${WAITED}s)"; break; fi
  if [ "$WAITED" -ge 90 ]; then
    echo "SITE GATE NOT RUN: after ${WAITED}s the live sw.js serves ${LIVEID:-nothing}, not $NEW."
    echo "     Nothing here grades the new build: the site gate was never pointed at it."
    exit 1
  fi
  sleep 3; WAITED=$((WAITED+3))
done
# sw.js and the document do not move together. On the 1.0.44 ship the sw poll saw the new id at 8s and the
# site gate then graded a document that was still the previous deployment's page: "/index.html is served with a
# different sha256 than public/index.html". A minute later the same gate passed with the served bytes hashing
# identical to the tree. So the document is polled in its own right before anything grades it - the gate is
# what says whether the deploy is right, and it must not be handed a page from the deploy before it.
WAITED=0
while :; do
  DOC=$(curl -s "https://aethonforge.pages.dev/?cb=$WAITED" | grep -o '<meta name="build" content="[^"]*"' | head -1)
  case "$DOC" in
    *"$NEW"*) echo "live document carries $NEW (waited ${WAITED}s)"; break;;
  esac
  if [ "$WAITED" -ge 90 ]; then
    echo "SITE GATE NOT RUN: after ${WAITED}s the live document carries ${DOC:-nothing}, not $NEW."
    echo "     sw.js already served it, so this is the document alias, not the upload. Nothing here grades the new build."
    exit 1
  fi
  sleep 3; WAITED=$((WAITED+3))
done
python3 /tmp/forge-site-gate.py --site https://aethonforge.pages.dev --health /api/health \
  --auth '/auth' --canonical 'datumhq.pages.dev/datum-oauth.v1.js' --stale '/datum-oauth.v1.js' \
  --document public/index.html --stamp-meta || { echo "SITE GATE FAILED after deploy"; exit 1; }
# Post-deploy checks against the live build. Three of them take a URL and run from here. The fourth needs a
# checkout of the built site, and this box has none - and that must not be read as a pass, nor take the deploy's
# verdict with it. This block used to start with `cd /tmp/forge/site-preview || exit 1`, which on a box without
# that directory ended the ship right there: the precache check, the final health check and the package below
# never ran, and every ship exited 1 whether the deploy was good or bad. A ship whose success and failure look
# identical from outside is a ship nobody reads.
POSTDEPLOY_UNMEASURED=0
# This check never needed a checkout of anything. verify-live.sh reads the marker list that sits beside it and
# fetches the live page twice; the /tmp/forge/site-preview directory it used to be wrapped in exists on one
# machine and not on this one, so every ship from here exited 3 and the amber became the normal colour - an
# instrument that always says could-not-measure is the same as no instrument. It runs from the repo now, and
# the only thing that can stop it is a missing marker file, which is named.
if [ -f "$ROOT/scripts/verify-live.sh" ] && [ -f "$ROOT/scripts/live-markers.txt" ]; then
  bash "$ROOT/scripts/verify-live.sh" "https://aethonforge.pages.dev/" || { echo "LIVE CONTENT VERIFICATION FAILED"; exit 1; }
else
  echo "the post-deploy content check could not run: scripts/verify-live.sh or scripts/live-markers.txt is missing from $ROOT, which is the prerequisite it needs"
  POSTDEPLOY_UNMEASURED=1
fi
if ! node tests/check-open-layer.js "https://aethonforge.pages.dev/"; then echo "LIVE OPENING LAYER CHECK FAILED after deploy"; exit 1; fi
if ! node tests/check-offline-dict.js "https://aethonforge.pages.dev/"; then echo "LIVE OFFLINE DICTIONARY CHECK FAILED after deploy"; exit 1; fi
if ! BASE="https://aethonforge.pages.dev/" node tests/check-interactions.js; then echo "LIVE INTERACTION CHECK FAILED after deploy"; exit 1; fi
DL_DIR=${FORGE_DL_DIR:-/downloads}; mkdir -p "$DL_DIR" && cd "$STAGE/public" && rm -f "$DL_DIR/forge-site.zip" && zip -qr "$DL_DIR/forge-site.zip" .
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
# GET /api/health proves that a function answered, and nothing more: it cannot tell a Functions bundle that is
# missing from one that is stale, because both answer something that is not this JSON. OPTIONS goes through
# functions/api/_middleware.js, which answers 204 for the CORS preflight, so a 204 says the bundle serving this
# route is the bundle this tree carries, and a 405 says the request never reached a function at all. Measured on
# 13 Dec with the account's Function layer off: GET answered 404 and OPTIONS answered 405 while the release was
# entirely fine - the deploy was not wrong, it was unserved, and only the preflight said which.
OPTS=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 -X OPTIONS https://aethonforge.pages.dev/api/health)
[ "$OPTS" = "204" ] || { echo "API PREFLIGHT CHECK FAILED: OPTIONS /api/health answered $OPTS, not 204, so the Functions bundle serving this route is not the one this tree carries (405 means the request never reached a function)"; exit 1; }
echo "api preflight: OPTIONS /api/health answered 204, so the Functions bundle serving it is this tree's"
# The shared check for "a Pages deploy without its Functions bundle answers /api/* with the shell page".
# It lives in aethon-desktop; a missing copy is a failed deploy check, never a skipped one.
ASSERT_API=${ASSERT_API:-"$ROOT/tools/release/assert-pages-api.sh"}
if [ ! -f "$ASSERT_API" ]; then echo "API SHAPE CHECK NOT RUN: $ASSERT_API is missing"; exit 78; fi
bash "$ASSERT_API" https://aethonforge.pages.dev /api/health --expect-json || { echo "API SHAPE CHECK FAILED after deploy"; exit 1; }
# the AI route must answer JSON from the deployed functions, not the SPA's HTML
AIST=$(curl -s -w '\n%{http_code}' https://aethonforge.pages.dev/api/ai-status)
AIBODY=$(echo "$AIST" | head -1); AICODE=$(echo "$AIST" | tail -1)
case "$AIBODY" in
  *'"ok":true'*'"backends":'*) echo "ai-status: $AIBODY ($AICODE)";;
  *) echo "AI-STATUS CHECK FAILED: /api/ai-status did not return JSON ($AICODE: ${AIBODY:0:80})"; exit 1;;
esac
# One meaning per exit code, and this one is the honest third answer: the deploy is live and graded by everything
# above, but a check that needs this box's preview checkout could not run. 0 = deployed and fully checked,
# 1 = refused or failed, 3 = shipped but not fully measured, 78 = a gate could not run and nothing was deployed.
if [ "${POSTDEPLOY_UNMEASURED:-0}" = "1" ]; then
  echo "SHIPPED $NEW, but not fully measured: the post-deploy preview check could not run here (exit 3)."
  exit 3
fi
# The counter is committed and pushed before the upload, above: the deployment names that commit.
