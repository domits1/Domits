# #3099 Elite website with one property gets the request and sent pages

Branch: `3099-elite-single-property-request`, base `acceptance`. Issue: #3099. Reviewed commits: 956c19cd5, c9923379e, a0070f03f and fb76a5f5f, each before it was made. Result: no blocking findings.

## What changed

An Elite website with one property still opened the short form (name, email, house rules) in its quote panel. It now uses the same request page (three steps; first and last name, email, phone, message, house rules) and sent page as a website with more properties. Essentials websites and Elite websites with more properties are unchanged.

- `listRoutableSiteProperties` (`rendering/websiteSiteProperties.js`) gives a website with one property, the Panorama template and its own pages switched on one entry: the main property, with a slug from the listing title and `isOnlyProperty`. Other websites get the served list as before. The public site page and the live view check in `WebsiteSiteRoute.jsx` both use it.
- For that entry `resolveSitePropertyRoute` serves only `/properties/<slug>/request` and `/properties/<slug>/sent`. Every other property path returns the not found page.
- The home page decision and the Book link still read the served list, so the home page of a one-property website stays its own home page and Book still goes to `#availability`.
- On the request and sent pages of the one property the menu and the breadcrumb say "Home", the sent page says "Back to home", the property link and "Change dates or guests" go to `/#availability`, and "See our other properties" is hidden.
- The quote context of that website carries `buildRequestHref`. After a quote that matches the chosen stay, `QuotePanel` shows a "Request to book" link to the request page with `checkIn`, `checkOut` and `guests` instead of the short form. The request posts for the site's main property without a `propertyId`, exactly as the request page of the main property on a website with more properties already does. The backend and the request payload are not changed.

## What could go wrong and how it is closed

| Risk | Closed by |
|---|---|
| An Essentials website (no own pages) loses the short form or gets a request link | `eliteSinglePropertyRequest.test.jsx` "keeps the short form in the quote panel of a site without its own pages"; `websiteSiteProperties.test.js` "routes no property of a site %s" (no pages, pages off, another template, no main property) |
| An Essentials website starts serving `/properties/...` | "shows the home page, not a request page, on the request path of a site without its own pages"; the existing `siteHostRouting.test.jsx` "property paths of a site without a served list of properties" |
| A website with more properties changes | `websiteSiteProperties.test.js` "keeps the served list of a site with more properties"; the existing suites `siteHostRouting.test.jsx`, `sitePropertiesHome.test.jsx`, `eliteSitePropertyRequestPage.test.jsx` and `eliteSitePropertySentPage.test.jsx`; the new "offers the other properties when the property cannot be booked" |
| The home page of a one-property website turns into the overview of properties | "keeps the home page with its availability section, not the overview of properties" |
| The request and sent paths do not resolve, or other paths do | "asks the details in three steps, quotes the stay as the main property and follows the sent request"; "shows the not found page on %s" (unknown slug, property page, photos); "finds the %p page of the one property: %p"; "opens the request path in the live view after the check" |
| The request page does not get the stay of the quote panel | "leads from the quote on the home page to the request page with the quoted stay"; `QuoteAvailabilitySection.test.jsx` "links the quoted stay to the request page in place of the short form when the site has that page" (also: no link once the selection changes) |
| A direct visit to `/sent` shows a request | "says there is no request to show on the sent path opened directly" |
| Copy about other properties on a one-property website | "names the home page in the menu and the path of the request page"; "leads back to the home page alone when the property cannot be booked" |

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (8/10) | rendering/websiteSiteProperties.js:6 | The public rendering now imports `suggestSitePropertySlug` from `editor/`; no cycle, but the dependency points from public code to editor code | Accepted: one pure function; moving it is a separate refactor |
| P3 (8/10) | rendering/booking/QuotePanel.jsx:386 | `{ ...quote, guests: quote.guestCount }` repeats `EliteSitePropertyBookingPanel.jsx:31` | Accepted: one line, a later extraction |
| P3 (7/10) | rendering/websiteSiteProperties.js:40 | `"panorama-landing"` again, next to `PANORAMA_TEMPLATE_ID` in `WebsiteSitePropertyPage.jsx:20` | Accepted |
| P3 (7/10) | rendering/templates/elite/EliteSitePropertySentPage.jsx:125 | "Back to home" sits in the component, "Home" for the menu in `WebsiteSitePropertyPage.jsx` | Accepted: both are covered by tests |
| P3 (6/10) | rendering/websiteSiteProperties.js:91 | The slug follows the listing title, so a renamed listing changes the address and an open request link shows the not found page | Accepted: visible, no silent failure |
| P3 (6/10) | rendering/booking/QuotePanel.jsx:244 | "Check availability" stays next to the new link, as it stays next to the short form today | Accepted: the panel keeps its current behaviour |
| P3 (6/10) | tests/eliteSitePropertyPhotos.test.jsx:36 | The hand-built page lacks the two new required fields (it already lacked three) and logs a PropTypes warning | Accepted |
| P4 (5/10) | WebsiteSiteRoute.jsx:21 | No separate live view test for an unknown slug of a one-property website; it runs the same function as the tested own-domain path | Accepted |

## Not in scope

- Backend, request payload, website booking payment and the reconcile run: unchanged.
- The Book link and the accommodation page keep going to `#availability`; the guest picks dates in the quote panel first.
- An Elite host whose one-property website has no own pages switched on looks like Essentials on the public site, because the public payload carries no plan; it keeps the short form. When the plan read fails the backend leaves out the pages, so the website falls back to the short form, never the other way round.
- A property page or photos page for the one property: the home page is that page, so those paths return the not found page.
- The editor preview has no quote context and shows no quote panel, as before.
