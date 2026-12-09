# Taking a published store down (unpublish) - it already existed

Written 2026-12-09, after being asked to build unpublish and finding it in the shipped build.

## The mistake this note exists to stop

On 9 December the FORGE owner was told: "You cannot delete a store. That is a hole in what he is
selling." That was wrong. The shipped v147 already had the whole path, client and worker. An hour
went into proving something that was there, not building something that was missing. Before
building a feature on the strength of a report that it is absent, grep for it and run it:

    grep -n "function unpub(" public/index.html
    grep -n "unpublish" publish/publish-worker.js

## Where it lives

- Client, `public/index.html`: `unpub()` posts `{id, key}` to `<base>/unpublish`, then deletes
  `site.pubId` and the key from `localStorage["forge-pub-keys"]`, and says
  "Unpublished. The link no longer works."
- Panel: the publish card carries an Unpublish button ("الغي النشر") and a confirm step
  ("أيوه، شيله" / "Yes, take it down"). The card is reached from `#pubrowb`
  ("Published site · manage or delete") in the settings overlay.
- Worker, `publish/publish-worker.js`: route `/unpublish` -> `Store.unpublish`. It compares
  `keyhash` (SHA-256 of the per-site key, stored at publish time) and only on a match deletes the
  `sites` row and every `files` row. A wrong or missing key returns 403 and touches nothing.
  After deletion the `/s/<id>/` route falls through to 404.
- Publishing is origin-gated: `ALLOWED_ORIGINS` is `https://aethonforge.pages.dev` and
  `https://*.aethonforge.pages.dev`, so a page served from localhost cannot publish. The publish
  journey gate therefore runs against the live origin, not the local static server.

## What is proved, and by what

`tests/check-journey-publish.js` (on demand, talks to the live worker, deletes what it creates):

1. click `#pubb` -> a site id and key are stored, the link answers 200;
2. put a stale key in the key map, click Unpublish, confirm -> refused, the link still answers 200,
   the app keeps the site id;
3. put the real key back, click Unpublish, confirm -> the link answers 404 and the app forgets the id.

Proved able to fail: with the stale-key step neutralised (the key map left holding the real key), the
gate reports `FAIL a stale key is refused and the store still answers 200 (got 404)` and exits
non-zero. A gate whose second step cannot go red would be decoration.

## What an unpublish does to people who were already there

- A customer with the page open in a tab keeps it: the storefront is one self-contained HTML page
  with its cart and checkout in the page itself. They can still complete an order after the store is
  deleted, and it opens WhatsApp to the owner with the lines and the total. The order reaches the
  owner even though the store is gone. Nothing in the page checks that the store still exists.
- A customer who already has the WhatsApp message keeps it. It is an ordinary WhatsApp thread with
  the owner, not a link into the store.
- A QR code already saved on someone's phone keeps pointing at the dead link and will 404.
- The worker serves published pages with `cache-control: public, max-age=60`, so a page can still be
  served from a cache for up to a minute after the store is deleted.

If any of that is unacceptable, the fix is a per-publish "closed" state the page checks on load
rather than deleting rows outright; that is a product decision, not a bug fix.
