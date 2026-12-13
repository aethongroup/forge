#!/usr/bin/env bash
# The one writer of public/version.json.
#
# Why this file exists: ship.sh and the payload path each wrote public/version.json, in two different shapes.
# The ship wrote three fields (build, deploy, product) and the payload path's record carries six (product,
# build, version, source_commit, server, id_def), so a ship replaced a record that says what it was built from
# with one that cannot. The tree hash caught it - "stamping the id changed the tree hash, so the id would
# describe bytes it no longer has" - and blocked the deploy, which is the guard working: had it been quiet,
# the site would have published a record with its provenance gone.
#
# Two writers with two shapes is the defect; one writer with two callers is the fix. The ship owns the build
# id. It does not own source_commit, server, id_def or version, and this writer will not invent them.
#
# Usage: version-record.sh <file> --build <id> [--deploy <id>] [--version <v>] [--source-commit <sha>]
#                               [--server <s>] [--id-def <n>] [--packed-by-commit <sha>]
#
# Only the fields named are changed, and only in place: every other byte of the file is kept exactly as it was,
# because this file is a published record. A field that is not already in the record is not added, because
# adding one changes the tree hash that the ship's own guard compares, and a guard quietened to let a deploy
# through is a guard that cannot refuse the next one.
#
# Exit 0 written, 1 refused (bad arguments, unreadable file, or the result is not the record asked for).
set -uo pipefail
FILE=${1:-}
[ -n "$FILE" ] || { echo "REFUSED: version-record.sh needs a file" >&2; exit 1; }
shift || true
[ -f "$FILE" ] || { echo "REFUSED: no version record at $FILE" >&2; exit 1; }

python3 - "$FILE" "$@" <<'PY'
import json, sys, re

path = sys.argv[1]
args = sys.argv[2:]
want = {}
i = 0
while i < len(args):
    k = args[i]
    if not k.startswith('--') or i + 1 >= len(args):
        print('REFUSED: bad argument %r' % k, file=sys.stderr); sys.exit(1)
    want[k[2:].replace('-', '_')] = args[i + 1]
    i += 2

raw = open(path, 'r', encoding='utf-8').read()
try:
    before = json.loads(raw)
except Exception as e:
    print('REFUSED: %s is not valid JSON (%s), so this writer will not touch it' % (path, e), file=sys.stderr)
    sys.exit(1)
if not isinstance(before, dict):
    print('REFUSED: %s is not an object, so it is not a version record' % path, file=sys.stderr)
    sys.exit(1)

out = raw
changed, skipped = [], []
for key, value in want.items():
    # in-place, byte for byte: the value of one key, never a re-serialisation of the whole record
    pat = re.compile(r'("%s"\s*:\s*)"(?:[^"\\]|\\.)*"' % re.escape(key))
    if pat.search(out):
        out = pat.sub(lambda m: m.group(1) + json.dumps(value), out, count=1)
        changed.append(key)
    elif re.search(r'"%s"\s*:' % re.escape(key), out):
        pat2 = re.compile(r'("%s"\s*:\s*)[^,}\s]+' % re.escape(key))
        out = pat2.sub(lambda m: m.group(1) + json.dumps(value), out, count=1)
        changed.append(key)
    else:
        skipped.append(key)

try:
    after = json.loads(out)
except Exception as e:
    print('REFUSED: writing %s produced invalid JSON (%s); nothing was written' % (path, e), file=sys.stderr)
    sys.exit(1)

# the fields this writer was asked to change must have changed, and nothing else may have
for key, value in want.items():
    if key in changed and after.get(key) != value:
        print('REFUSED: %s was asked to become %r but reads %r; nothing was written' % (key, value, after.get(key)), file=sys.stderr)
        sys.exit(1)
for key in before:
    if key not in want and before[key] != after.get(key):
        print('REFUSED: %s changed as a side effect (%r -> %r); this writer changes only what it is told to'
              % (key, before[key], after.get(key)), file=sys.stderr)
        sys.exit(1)
for key in after:
    if key not in before and key not in want:
        print('REFUSED: %s appeared in the record without being asked for' % key, file=sys.stderr)
        sys.exit(1)

with open(path, 'w', encoding='utf-8') as f:
    f.write(out)
print('version record: changed %s%s' % (', '.join(changed) or 'nothing',
      ('; not in this record, so not added: ' + ', '.join(skipped)) if skipped else ''))
PY
