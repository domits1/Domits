# #3099 Send only the property cards to an Elite website's home page

Branch: `3099-elite-site-render-cards`, base `acceptance`, not stacked: it needs no code from #4291 and merges with it without a conflict (the shared `serveOrFail` split is the same text), and the backend site property tests of both pass together. Reviewed: every commit before it was made, then the whole branch once more.

## What changed

- `GET /property/website/public/render?siteProperties=cards`: every other property is a card, `isCard: true` with only `property` (id, title), the first image, `location` and the Guests and Bedrooms details, exactly what `buildSitePropertyCards` reads. Without the parameter the answer is unchanged.
- `?siteProperty=<slug>`: `{ siteProperty: { propertyId, slug, propertySnapshot } }` for one property that this site serves (in the published list, a snapshot of this publish, live host and `ACTIVE`, the plan allows it). Anything else is 404 `site_property_not_found`; a failed read is a 500. It records no `PUBLIC_SITE_OPENED`.
- The site asks for cards. The property, photos, request and sent pages load the full snapshot of their property: a loader, then the page, or "We could not load this property." with Try again, or "This property is not available." with a link to the other properties. The property asked last wins; loaded snapshots are kept.

```
home      ▶ render?siteProperties=cards ▶ main snapshot + cards ▶ EliteSitePropertiesHome
property  ▶ card in the list? ── no ──▶ page at once (main, or an old backend sent it in full)
              └ yes ▶ render?siteProperty=<slug> ▶ full snapshot ▶ page
                                               └▶ 404 not available · other error Try again
```

## Sizes on the same test data

Each other property is the fixture listing (`backend/prerender/__fixtures__/renderPayload.json`) with 20 photos, 3.7 KB. Real listings are 5.6 to 22.7 KB, so real answers are larger on both sides.

| Site | Before, every page view | After, home | After, a property page on top |
|---|---|---|---|
| 12 properties (the acceptance limit) | 42,722 B | 7,638 B | 3,637 B |
| 100 properties (with #4291) | 365,506 B | 48,382 B | 3,661 B |

## What could go wrong and how it is closed

| Risk | Closed by |
|---|---|
| A slug returns a property that is not published on this site | Only an entry of the served list; tests for unknown, main, another host, archived, no plan |
| A read failure looks like "not available" | 500, the page offers Try again (test) |
| Deploy order | Cards only on request; a page shows a property sent in full at once (tests both ways) |
| The slower answer of a first property replaces the second | Answers count only while their slug is asked; hook and page tests fail without that guard |
| A card looks different from today | Parity test with the backend's own card function |
| A cached or old answer | API Gateway caching is off on stage `default` of `wkmwpwurbc` (read-only check, 2026-12-15); the site still accepts only a full snapshot of exactly the asked slug |
| One visit counted twice | The property request records no visit (test) |

The prerender, the JSON-LD and the sitemap do not read the other properties; the quote reads full snapshots on the server, unchanged.

## Not taken over

| Where | Finding | Why |
|---|---|---|
| websitePropertySnapshotView.js | The card keeps `images[0]`; if that image is invalid the card shows the placeholder while the page shows the next photo | Uploaded photos have keys; copying the frontend key checks would drift |
| propertyController.js | A stored list the old code refuses (after a rollback of #4291) answers 400 with a technical message | Only after such a rollback; the home then shows the main property only |
| useSitePropertySnapshot.js | Going back to a property still loading asks again; a hanging request waits for the API Gateway timeout | The right property is still shown |
