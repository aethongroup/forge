# What is missing from FORGE, and what each one would take

Nine of the fifteen things the forwarded offer lists are in the product and most are gated. The six
below are not absences in the platform: they are things a business gives its customers, and each needs
a person, a decision or a purchase rather than code. Written down so the gap reads as a short list with
owners instead of as "not built".

| # | The offer promises | State | What it would actually take | Owner |
|---|---|---|---|---|
| 5 | Official company email addresses | not built | A domain we control (we have aethonforge.pages.dev, not a mail domain), a mailbox provider, and a decision on which addresses exist. Costs money per mailbox per month; the provider has to be chosen before a price means anything. | him to choose the provider and the addresses; me to wire DNS and test delivery |
| 6 | Social media links on the site | not built | The accounts have to exist first, and the URLs have to be his. Nothing to build until there are four or five real profile URLs; after that it is a footer row and one i18n key. | him for the URLs; me for the row |
| 11 | A blog | not built | An author (a name that writes), a place for the posts to live, and a decision on whether posts are pages of the published store or a separate site. Without an author it is an empty page with a heading. | him for the author and the place; me for the build once those exist |
| 12 | A WhatsApp support group | not built | A group he creates and invites customers to. There is nothing for the product to ship; the offer sells his availability. | him |
| 14 | A free ebook | not built | Somebody has to write eight secrets that are actually true. This is content work, not engineering. | him, or a writer he hires |
| 15 | A free marketing consultation | not built | His time, or a marketer's. The product can only offer it. | him |

## The one line that is built but not proved

Multi-page sites. Measured live on 9 Dec against the real publish server, two-page store
`https://forge-publish.aethongroup.workers.dev/s/1d93ae9825/`:

- `/` 200, 3,352 bytes, page one, nav links to `index.html` and `menu.html`
- `/menu.html` 200, 3,761 bytes, page two, title "Mona Pages Test · Menu", h1 "Our menu"
- `/style.css` 200 text/css, `/app.js` 200 text/javascript

So pages link and serve. One defect found by measuring: `/menu` with no extension answers 200 with
**page one** (3,352 bytes, identical to `/`), because the worker falls back to index.html for any
extensionless path it cannot find. A visitor who drops the `.html` sees the wrong page and no error.
Proposed fix, not shipped: try `<path>.html` before falling back to index.html, and answer 404 when
neither exists.

## A gate that measures an animation cannot poll it

Written 13 Dec after three attempts to build a smooth-scroll gate, all three of which hung in the same
place: a generated page with a smooth scroll in flight can be put into a state where an evaluate against
it does not return. The renderer is not busy (rAF still ticks, performance.now still answers) and the page
is not wrong - a person never calls evaluate, so a page that animates is fine for a person and hostile to
a harness. But a gate that measures an animation must sample from inside the page with rAF and read the
whole trail once, after the animation has had time to finish, and must never poll with an evaluate while
the scroll is moving.

The same shape appeared in the paint gate: five viewport captures through one long-lived page, and the
fourth never came back. One capture per page fixed it.

Two rules from that, and they apply to every browser gate here:

- Never interleave a protocol call with an animation. Scroll instantly in a gate that is not measuring the
  animation, and sample in-page when it is.
- A gate that hangs is not a slow gate. Instrument its phases before optimising it: 161 ms of work in a
  100-second run means something stopped answering, and the page may be perfectly fine.

## The Bosnian pack's ekavian forms, and the record of the substitution

Written 13 Dec. Eight values in `public/i18n/bs.json` carried Serbian ekavian forms where Bosnian wants
the ijekavian ones. They were found by `tools/release/i18n_ijekavian_rule.mjs` in the shared repo, and
fixed in `f9a878ee` ("bs: eight values lose their Serbian ekavian forms").

The numbers on both sides, from the same command against the same rule:

- at `98968c1`, `--extra public/i18n/bs.json` -> **8**: `promeni` twice, `promenite`, `poslednja`,
  `promeni` + `cenama`, `cena`, `vrednost`, `Levo`
- at `e431a766` (which carries `f9a878ee`), the same command -> **0**, `--gate` exit 0; `hr.json` -> 0 too

Both zeros are the rule's own kind of zero: "A count of zero means this list did not match the text, not
that the text is clean: the list holds only the alternations somebody wrote down, and a form nobody wrote
down is not judged at all." The list matched before and does not match now, which is the substitution
showing rather than a claim about Bosnian.

The commit message records the result and not the counts; published history is not rewritten for
bookkeeping, so the counts live here and the next commit that touches `bs.json` carries them forward.

One more thing this exposed: the rule's built-in `forge site` surface read `forge-site/i18n` in the shared
repo, which is the mirror deleted in `07af94505`. From then on that surface reported "not present" and
contributed nothing, which reads as clean to anyone who did not know the mirror was gone. A one-off
`--extra` is how the numbers above were measured, and it is not a fix for that.

## Why a green here is manual, and how to reproduce it

Written 13 Dec. `aethongroup/forge`'s Actions do not start jobs: every run fails with zero steps in
seconds. Measured on four runs across three workflows - FORGE ship (16:03Z, 02:24Z and 00:36Z on 13 Dec),
FORGE daily sweep (11 Dec), FORGE web artifact (10 Dec) - each one `steps: 0`. It predates the change that
prompted the measurement, and `aethongroup/aethon-desktop`'s workflows were starting jobs in the same
minutes, so it is this repository's runner assignment and not the code, the workflow file, or the account.
The cause on the account side is recorded in the workflow-gates record: private-repo Actions minutes are
exhausted, and nothing ships from a private repo until that is cleared or the repo is made public.

So a rule that lives in a workflow step is proved here by hand, on the exact bytes that are pushed, and the
proof goes in this file rather than a CI link that would be red for a reason unrelated to the rule.

The first one, the i18n placeholder rule (`tools/i18n-placeholders.mjs`, commit `9924832a`), run in a clean
worktree at that commit:

    $ node tools/i18n-placeholders.mjs --surface forge --root .
    ok   forge: 97 pack(s), source 381, no stray placeholder          # exit 0
    $ node tools/i18n-placeholders.mjs --self-test
    self-test: 10/10                                                  # exit 0

Both commands are the ones the two steps in `forge-ship.yml` run, so this is the same measurement the
workflow would make, taken by hand. When the repository's Actions start jobs again, the steps run
themselves and the manual proof stops being the only one.

One dispatch per change is the limit while the wall is up. Dispatching again to watch it fail costs a run
and proves what the last four runs already proved.

## The placeholder-rule copy: built and hand-proved, not proved by a run

`tools/i18n-placeholders.mjs` in this tree is a verbatim copy of aethon-desktop's
`tools/release/i18n-placeholders.mjs`, pinned by sha256 and upstream commit in
`tools/i18n-placeholders.pin`. Two checks stand beside it:

- `tests/check-placeholder-copy.mjs` - the copy here is the pinned file. No network, no token. Runs in
  `forge-ship.yml` beside the rule's own steps.
- `tests/check-placeholder-upstream.mjs` - the pin is still upstream. Reads aethon-desktop; exit 1 when the
  pin no longer matches (a red, never a note), exit 78 when the token cannot read that repository (NOT RUN,
  which is not a pass).

Both are proved by hand: the rule runs on this file (97 of 98 pack files, source 441, no stray
placeholder), the self-test is 10/10, the digest check passes and turns into COPY DRIFTED with both
digests when one line is appended, and the upstream check answers 0 / 1 / 78 on a correct pin, a planted
wrong pin, and no token.

The two workflow steps are **built and hand-proved but unproved by a run**: this repository's Actions start
zero steps - an account-level block on private repositories, not a fault in the workflow - so no run has
executed them. Do not read them as tested until a run does.
