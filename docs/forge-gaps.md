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
