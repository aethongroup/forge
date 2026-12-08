#!/usr/bin/env bash
# Verify a deploy against the change itself, not against a version stamp: a 200, a successful upload and a
# version number are all claims about the deploy, not about the page. Reads the live page twice, because one
# read can hit a stale edge copy and read as a failure.
set -u
BASE="${1:-https://aethonforge.pages.dev/}"
MARKERS="$(dirname "$0")/live-markers.txt"
fail=0
for attempt in 1 2; do
  body="$(curl -s "$BASE")"
  fail=0
  while IFS= read -r line; do
    case "$line" in ''|'#'*) continue;; esac
    sign="${line:0:1}"; needle="${line:2}"
    if [ "$sign" = "+" ]; then
      case "$body" in *"$needle"*) ;; *) echo "MISSING: $needle"; fail=1;; esac
    else
      case "$body" in *"$needle"*) echo "STALE: $needle is still served"; fail=1;; esac
    fi
  done < "$MARKERS"
  if [ "$fail" = "0" ]; then echo "live page verified by its content (read $attempt)"; exit 0; fi
  [ "$attempt" = "1" ] && { echo "first read failed, re-reading once for edge lag"; sleep 5; }
done
echo "LIVE VERIFICATION FAILED"
exit 1
