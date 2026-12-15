# The concurrency rule for this repository's workflows

Two rules, stated once here so the workflow comments can cite them instead of each restating a
different half. `tools/ci/concurrency-audit.py` reads `.github/workflows/` and grades every file
against them, and `scripts/ship.sh` runs that audit as a gate on both paths that can write. A rule
with no check is a wish: these three files carried the rules in prose and in comments for a day while
nothing could fail, and the first new workflow added would have been the proof.

## Rule 1: every workflow declares a group

Every file in `.github/workflows/` has a top-level `concurrency:` block with a non-empty `group:`.

A workflow with no group runs in parallel with itself. Two runs of the same job then share whatever
they touch, and the second one is not a replacement for the first: it is a second one. For a
publishing job that is two releases racing; for a checking job it is two reports on two trees, and
the older one lands last.

A group that is meant to be one-per-branch is written `${{ github.workflow }}-${{ github.ref }}`. A
group that is deliberately repository-wide - a ship, which must not run twice at once on any branch -
is written as a fixed name.

## Rule 2: cancel-in-progress follows what the workflow can put outside the repository

`cancel-in-progress:` is stated explicitly, and its value follows one test: can this workflow create
something durable outside the repository?

- **It publishes** (a release, a tag, a deployed site, a published package or image): `false`. A
  cancelled publisher leaves a tag behind its files, and the next run starts from that half-published
  state. Superseding a publisher is not a saving, it is a mess.
- **It only checks and reports**: `true`. A superseded check is worthless anyway; keeping it alive
  holds a runner and writes a report about a tree nobody has any more.

"Publishes" is decided by what the file runs, not by what its name suggests. The audit counts these,
each on a line with its comments removed:

| marker | why |
| --- | --- |
| `gh release create` / `gh release upload` | creates or adds to a release |
| `softprops/action-gh-release`, `actions/upload-release-asset`, `actions/create-release` | the same, through an action |
| `wrangler deploy`, `wrangler pages deploy` | puts a site or worker live |
| `npm publish`, `yarn publish`, `pnpm publish` | publishes a package |
| `docker push` | publishes an image |
| `twine upload` | publishes to a package index |
| `git push --tags`, `git push --follow-tags` | pushes a tag |
| `inputs.deploy` | a dispatch input that reaches a live deploy |
| `scripts/ship.sh` without `--gates` on the line | the ship's default path stages and deploys |

An artifact uploaded for a run's own logs or evidence is not in that table. It is disposable and
retention-limited; nothing outside the repository depends on it, and a cancelled run leaving one
behind costs nothing.

Stating `cancel-in-progress` is part of the rule, not a formality. GitHub's default is `false`, so a
checking workflow that leaves the key out silently serialises instead of superseding, and reads
exactly like one that chose to.

## Running it

```
python3 tools/ci/concurrency-audit.py --root .            # grade the tree
python3 tools/ci/concurrency-audit.py --self-test         # prove each verdict on planted fixtures
```

Exit codes, one meaning each: `0` every workflow follows the rule and at least `--min-workflows`
(default 3) were found; `1` at least one breaks it, named with its reason; `2` the command line is
wrong; `3` could not measure - no directory, fewer files than the floor, an unreadable file, or a
`cancel-in-progress` written as an expression this check cannot read. A run that cannot measure is
not a pass and says so. `78` is not used: the check reads only local files and has no external
dependency, so it has no "did not run" state.

The floor exists because a scan that finds nothing and passes is the defect this whole file is about.
Lowering it to make a tree green is the same defect wearing a different hat: if the tree really has
fewer workflows, say which ones went and why in the commit that changes the number.
