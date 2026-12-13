# #3099 Offer the Essentials and Elite cards by the host's plan in the website builder

Branch: `elite-site-template-choice`, from `acceptance`. Issue: #3099. Reviewed commits: 38f1fda13, 3cd6e4c50, then 80fb0d460, 62b6fbe5c, 6c230177d and 1230aaaf1 after a separate review, each before it was made. Result: no blocking findings left.

The template picker showed "Essentials" (Panorama Landing, where every Elite feature works) and "Elite" (Trust Signals, Coming soon for everyone), so an Elite host had to pick Essentials to get Elite. The picker now shows the two plans, and both build Panorama Landing.

```
GET /property/website/rate-plan?view=entitlements  (useWebsiteEntitlements)
        │ loading ─────────────▶ Essentials picked; Elite card: "Checking your plan..."
        │ failed ──────────────▶ Essentials picked; Elite card: "Your plan could not be checked." + Try again ─▶ read again
        │ read, no multi_property ▶ Essentials picked; Elite card: "Upgrade to Elite" ─▶ plan page
        │ read, multi_property ──▶ Elite picked; Essentials card: "Included in your Elite plan."
        ▼
"Build my website" ─▶ a Panorama Landing draft, as before
saved websites list, editor badge: Panorama Landing named "Elite" or "Essentials" by the plan read, "Website" until it is read
return to the tab (visible or focus) ─▶ quiet read again, at most once per ten seconds; a failed read keeps the known plan
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | WebsiteBuilderPage.js | Elite must never look selectable while the plan is loading or after a failed read. | Closed: `isElitePlan` reads an empty set until the plan is read; tests for loading, failure and retry; breaking it on purpose turned 9 tests red. |
| P2 (8/10) | websiteTemplates.js | Saved websites on Trust Signals must keep rendering and opening in the editor. Whether any exist can't be read without the database. | Closed without the data: the template stays in the catalog and the renderer registry and is only left out of the picker; the editor opens any saved template. Nothing of it is deleted, because saved websites may still use it. Its name is now "Trust Signals" instead of "Elite", so such a website is not labelled with a plan it may not have. |
| P2 (8/10) | websiteTemplates.js | A host who downgrades later. | Closed: the label and the cards follow the plan of each read, so the website shows Essentials and the Elite card offers the upgrade; the Elite features of the website stop per host plan, as before. |
| P2 (9/10) | useWebsiteEntitlements.js | An open builder kept Elite picked after the host downgraded in another tab, because the plan was read on mount and on retry only (separate review). | Fixed in 80fb0d460: the plan is read again when the tab becomes visible or gets focus, once for both, never while a read runs, at most once per ten seconds and never for a hidden tab; it is not shown as loading, and a failed read keeps the plan that is known. |
| P2 (9/10) | websiteTemplates.js | A failed plan read named an Elite host's website "Essentials" in the list and the editor badge (separate review). | Fixed in 62b6fbe5c: "Website" until the plan is read; the pinned editor page may now differ in that badge only. |
| P3 (8/10) | WebsiteBuilderPage.js | Step 2 still asked to "select the layout direction", while the cards can't be picked by hand (separate review). | Fixed in 6c230177d: the title and the text say in four languages that the plan decides the website type, with the upgrade link for an Essentials host. |
| P3 (8/10) | websiteTemplates.test.js | The save key test called the draft service with the key itself, so a builder sending another key would pass (separate review). | Fixed in 1230aaaf1: it clicks "Build my website" for both plans and reads the key from the request the draft service sends. |
| P3 (7/10) | useWebsiteEntitlements.js:46 | "Elite host" is told by `website.multi_property` here and by `website.unlimited_pages` in `useWebsiteEditorSitePages.js:13`. | Accepted: the server gives both only to the Elite plan (`WEBSITE_PLAN_ENTITLEMENTS`); `multi_property` is the feature the next change builds on. |
| P3 (6/10) | WebsiteEditorPage.js | The editor badge says "Website" while the plan is read, then the plan. | Accepted: never a plan name before the plan is read. |

Checks: 8 of 8 guards broken on purpose turned a test red (Elite picked while loading, Elite always picked, no upgrade link, a retry that reads nothing, a label that ignores the plan, the editor badge from the template, Trust Signals offered again, no note on Essentials for an Elite host), and 10 of 10 for the review fixes (no read on focus, none on a visible tab, no guard for a read in flight, no wait of ten seconds, a read while hidden, loading shown on a return, a failed return read that forgets the plan, Essentials for an unread plan, a known plan from a failed read, the builder saving another key). Web `npm test`: 347 suites and 5203 tests green, 6 skipped as on acceptance.

## Not in scope

- Counting saved websites on Trust Signals needs a database read; the change keeps them working either way.
- Choosing the properties of an Elite website while creating it is the next change, on `elite-site-create-properties`.
- One shared "Elite host" check for the builder and the editor.
