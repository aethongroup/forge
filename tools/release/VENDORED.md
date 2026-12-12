# Vendored from aethon-desktop

These files are copies, not forks. They are pinned to one commit and their sha256 is recorded here so a
copy that drifts from the original is visible as a hash mismatch rather than discovered later as a gate
that measures something else.

| file | source | commit | sha256 |
| --- | --- | --- | --- |
| tools/release/assert-pages-api.sh | aethon-desktop tools/release/assert-pages-api.sh | a3790aca | b5c919f2d83d685fd1493f30c8c0ce60dd2dcaa7ef324a42eb59e2480e1dc7f9 |
| tools/ci/require-binaries.sh | aethon-desktop tools/ci/require-binaries.sh | a3790aca | c1c7f93667d58f2567d11599d12004c2a8370e1f15b78f1975d659e9702b356c |

The layout is the source layout on purpose: assert-pages-api.sh calls `$(dirname "$0")/../../tools/ci/
require-binaries.sh`, so it has to sit two directories under the root for that path to resolve. Placing it
at tools/release/ is what makes the vendored copy run unmodified - the prelude is the part that turns a
missing binary into exit 3 (cannot measure) instead of a crash that reads as a pass.

Refresh: fetch both files at the new commit, update this table, and prove the three cases in the commit
message - an API path that answers JSON passes, the shell page fails with exit 1, and with curl absent it
exits 3 and never 0.

Not vendored on purpose: `tools/release/assert-live-version.sh` is fetched at run time by
`scripts/deploy-from-payload.sh` from aethon-desktop at the commit pinned in that script, and its sha256 is
checked against the pin before it runs. A copy here would be a second file to keep in step with the
original; the pin plus the hash is the record of where it came from.
