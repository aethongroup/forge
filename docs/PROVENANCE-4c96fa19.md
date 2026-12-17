# Why aethonforge.pages.dev was attributed to 4c96fa19

No deployment happened on 4c96fa19. The commit arrived at the host as a committed file.

- `public/version.json` is committed in aethongroup/forge and carries
  `"build": "forge-v13bb264", "version": "1.0.44", "source_commit": "4c96fa19..."`.
- The deploy (run 49750243064, `forge-site-deploy.yml`) published the tree at f069528 and wrote
  `build.json` itself: `id vc331498`, `source_commit f069528...`.
- The served page's `<meta name="build">` is `vc331498`, so the page that shipped is the deploy's.
- Cloudflare Pages publishes a deployment atomically: every served file comes from that upload.
  `version.json` therefore shipped from the f069528 tree, and it is the stale committed copy.
- `version.json` is the only file in `public/` that names a commit, so a provenance table reading
  it attributed the live site to 4c96fa19 - a commit with no run, because nothing ever deployed it.

## Why the table was fooled

It read every document that carried a commit and treated them as equally authoritative. Two
documents can both look like provenance and only one can be right: the one the deploy wrote. A
provenance reader must prefer the deploy-written record and treat a committed document's commit
field as a claim, not a fact - or the tree should not carry one at all.

## The close

`tests/check-provenance-docs.mjs` refuses a tree that ships a document naming a commit other than
the one being deployed. Proved both ways: it fails on the tree as it stands, and passes when the
document names the deploy commit.

The deploy step this needs, next to the build.json write it already does:

    node tests/check-provenance-docs.mjs "$GITHUB_SHA"     # before publish
    node tools/check-served-provenance.mjs --url https://aethonforge.pages.dev   # after publish

Decision: the deploy writes it. `tools/stamp-version.mjs <public-dir> "$GITHUB_SHA"` derives the id
with the same build-id.py call the deploy already makes, writes `build` and `source_commit` into
`public/version.json`, and reads it back. Proved end to end on this tree: stamping produced build
ved17cd4 with source_commit e120334, and the gate then passed on the same commit; before the stamp
the gate failed.

A committed document cannot know the commit it will be published in, so committing the field
guarantees it goes stale - and the failure mode is not "missing", it is "confidently wrong".
