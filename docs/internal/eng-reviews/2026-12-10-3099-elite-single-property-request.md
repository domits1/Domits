# #3099 Elite website with one property gets the request and sent pages

Branch: `3099-elite-single-property-request`, base `acceptance`. Issue: #3099. Reviewed commits: 956c19cd5, c9923379e, a0070f03f, fb76a5f5f, 8031b894c, 5501a391e, 585d82829, 5c7b8f19c, a0303460d and fee356fd2, each before it was made, after a second review of the first four. Result: no blocking findings left; the one blocking finding of the second review is fixed.

## What changed

An Elite website with one property still opened the short form (name, email, house rules) in its quote panel. It now uses the same request page (three steps; first and last name, email, phone, message, house rules) and sent page as a website with more properties. Essentials websites and Elite websites with more properties are unchanged.

- PropertyHandler reads the host's plan once per public render (`servePublicSiteSettings`, also for sites without page settings) and adds `allowsEliteSiteFeatures: true` only when the plan holds both Elite site entitlements, and `mainPropertySlug` when the served overrides list the main property with a valid slug. A failed or slow plan read gives no flag. No other public field changes.
- `listRoutableSiteProperties` (`rendering/websiteSiteProperties.js`) gives a site with no served list, the Panorama template and the flag one entry: the main property with `isOnlyProperty`, under `mainPropertySlug` or else a slug from the listing title. Own pages do not matter. The public site page and the live view check in `WebsiteSiteRoute.jsx` both use it.
- For that entry `resolveSitePropertyRoute` serves only `/properties/<slug>/request` and `/sent`; every other property path returns the not found page.
- The home page decision and the Book link still read the served list, so the home page stays its own home page and Book still goes to `#availability`.
- On those pages the menu and breadcrumb say "Home", the sent page says "Back to home", "See our other properties" is hidden, and the property link and "Change dates or guests" go to `/?checkIn&checkOut&guests#availability`.
- After a quote that matches the chosen stay, `QuotePanel` shows a "Request to book" link to the request page with the stay instead of the short form. Back on the home page the panel starts from a carried stay (quotes it, guests capped to the capacity) and scrolls to it, also without own pages. The request posts for the main property without a `propertyId`, as the multi-property request page already does.

## What could go wrong and how it is closed

| Risk | Closed by |
|---|---|
| A non-Elite site loses the short form or gets a request link or route | "keeps the short form in the quote panel of a site whose plan is not Elite"; "shows the home page, not a request page, on the request path of a site whose plan is not Elite"; `websiteSiteProperties.test.js` "routes no property of a site %s" (plan not Elite with or without pages, another template, no main property) |
| An Elite host without own pages keeps the short form | "leads from the quote on the home page of a site %s its own pages to the request page"; "routes the one property of an Elite site %s under the slug of its title" |
| A failed plan read shows Elite pages, or a non-Elite answer changes | backend "answers the site without page settings, not an error, when the plan cannot be read", "answers byte for byte the stored acceptance response for a host without a plan, by %s", "tells that the site of an Elite host allows Elite site features and changes nothing else", "keeps only what the entitlements %p allow"; web "adds no Elite flag for an answer with %p" |
| The configured address is lost when the served list falls back to one property | backend "stops serving a property deactivated after publish, and the site falls back to one property", "finds none, without throwing, for %s"; web "routes the one property of an Elite site under %s", "serves the request page under the address the host gave the main property" |
| A website with more properties changes | "keeps the served list of a site with more properties"; "offers the other properties when the property cannot be booked"; the existing suites `siteHostRouting`, `sitePropertiesHome`, `eliteSitePropertyRequestPage` and `eliteSitePropertySentPage` |
| The one-property home turns into the overview of properties | "keeps the home page with its availability section, not the overview of properties" |
| The request and sent paths do not resolve, or other paths do | "asks the details in three steps, quotes the stay as the main property and follows the sent request" (no `propertyId` in quote or booking); "shows the not found page on %s"; "finds the %p page of the one property: %p"; "opens the request path in the live view after the check" |
| The stay is lost between quote panel and request page, either way | "leads from the quote on the home page of a site %s its own pages to the request page" (exactly two quotes); `QuoteAvailabilitySection.test.jsx` "links the quoted stay to the request page in place of the short form when the site has that page"; "takes the stay back to the quote panel of the home page, which quotes it again" |
| A direct visit to `/sent` shows a request | "says there is no request to show on the sent path opened directly" |
| Copy about other properties on a one-property site | "names the home page in the menu and the path of the request page"; "leads back to the home page alone when the property cannot be booked" |

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| Blocking (second review) | rendering/websiteSiteProperties.js:86 | Elite was decided from enabled pages, so an Elite host without them kept the short form | Fixed in 8031b894c (backend flag from the plan) and 5501a391e |
| Should fix (second review) | rendering/websiteSiteProperties.js:83 | A configured list that is served empty fell back to the title slug | Fixed in 585d82829 and 5c7b8f19c |
| Check (second review) | WebsitePublicSitePage.jsx:225 | Bare `/properties` shows the home page on the own domain, the live view answers not found | Not changed: acceptance already does this for every site (siteHostRouting "shows the overview of all properties on %s" and the live view page check) |
| Should fix (second review) | rendering/WebsiteSitePropertyPage.jsx:74 | The way back dropped the stay | Fixed in a0303460d |
| Not taken over (second review) | rendering/websiteSiteProperties.js:222 | `buildSitePropertyStayQuery` drops 100+ guests | Shared with the multi-property flow; the guest can change the count on the request page |
| Minor (second review) | tests/eliteSinglePropertyRequest.test.jsx | Second quote and booking body not asserted | Fixed in fee356fd2 |
| P2 (8/10) | PropertyHandler/controller/propertyController.js:3353 | Every public render now reads the plan, before only sites with Elite settings | Accepted: needed to decide from the plan; parallel with the other reads, 3 s limit |
| P3 (7/10) | business/service/websiteElitePageSettings.js:66 | When the plan store is down every render logs one error | Accepted: visible, bounded, falls back to the short form |
| P3 (6/10) | business/service/websiteElitePageSettings.js:23 | The flag needs both Elite site entitlements | Accepted |
| P3 (7/10) | PropertyHandler/controller/propertyController.js:1847 | `mainPropertySlug` is also served next to a full list | Accepted: the same public slug the list carries |
| P3 (8/10) | rendering/websiteSiteProperties.js:6 | Public rendering imports `suggestSitePropertySlug` from `editor/`; no cycle | Accepted: a separate refactor |
| P3 (8/10) | rendering/booking/QuotePanel.jsx:386 | `{ ...quote, guests: quote.guestCount }` repeats `EliteSitePropertyBookingPanel.jsx:31` | Accepted: a later extraction |
| P3 (7/10) | rendering/templates/elite/EliteSitePropertySentPage.jsx:125 | "Back to home" sits in the component, "Home" for the menu in `WebsiteSitePropertyPage.jsx` | Accepted: both tested |
| P3 (6/10) | rendering/templates/PanoramaLandingTemplate.jsx:1306 | A one-property Elite site without own pages now also scrolls when opened at `/#availability` | Accepted: as Elite sites with pages |
| P3 (6/10) | rendering/booking/QuotePanel.jsx:244 | "Check availability" stays next to the new link, as next to the short form | Accepted |
| P3 (6/10) | tests/eliteSitePropertyPhotos.test.jsx:36 | The hand-built page lacks the two new required fields and logs a PropTypes warning | Accepted |

One full web run failed `siteHostRouting` "shows the request page of the other property on its request path" on `document.title`; it passed alone three times and in the next full run, with no change to that path.

## Not in scope

- Website booking payment, reconcile run and the request payload: unchanged. The backend change is the plan read and two public fields of the render.
- The Book link and the accommodation page keep going to `#availability`.
- A plan with only one of the two Elite site entitlements gets no request pages.
- A property page or photos page for the one property: the home page is that page, so those paths return the not found page.
- The editor preview has no quote context, as before.
