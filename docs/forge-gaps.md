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
