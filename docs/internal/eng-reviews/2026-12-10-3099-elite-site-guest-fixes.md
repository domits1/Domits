# #3099 Guest fixes on the host websites (B2 to B6)

Branch: `3099-elite-site-guest-fixes`, base `acceptance`. Issue: #3099. Reviewed commits: 0b24928ab, 28e27a88b, cc43354d3, 5b53b6a66, 70646cbcb, 0836f5abf, 98da74e7e, 698662234 and ee5813bc2, each before it was made. Result: no blocking findings.

## What changed

- B2: the developer text above the calendar ("Imported external bookings and PMS ...", "No external bookings ...") is gone. Every site shows one guest text in en, nl, de or es. The language is the site's `primaryLocale` from the render payload (`nl_NL` reads as nl, anything else as en). The builder writes `en` today, so live sites show English until a host can pick a language. A host's own calendar text still wins. A saved text that equals one of the two old developer texts counts as not set, on the site and in the editor.
- B3: while a request is sending and after it was sent, the calendar keeps past days grey and disabled and reserved days marked. Every cell is disabled. The chosen range stays visible.
- B4: one helper, `rendering/siteStayTimes.js`, gives the shown times: check-in is `checkIn.from` and check-out is `checkOut.from` (the editor's meaning), as HH:MM. It falls back to `checkOut.till` only when `from` is empty, because the server then asks for that time to be accepted. An empty time hides its line.
- B5: one formatter, `rendering/formatSiteMoney.js`, for every price on the site: base rate, quote panel, sent panel, Elite cards and nightly price. It uses en-GB, the booking currency (EUR when none), no decimals for whole amounts and two otherwise: "€2,733", "€2,450.50".
- B6: on a site surface (site host, `/website-live`, `/website-preview`) App does not read the user attributes, and `UserProvider` makes no Amplify call. `GetUserInfo` gives `{}` for a visitor who is not signed in.

## What could go wrong and how it is closed

| Risk | Closed by |
|---|---|
| The host's own calendar text is replaced | `websiteGuestCalendarText`: "is the description the host wrote when there is one"; editor: "keeps the calendar text the host wrote" |
| An Essentials or an Elite site still shows the developer text | `websiteGuestCalendarText`: "is the guest text on an Essentials site", "... on an Elite site with site pages" |
| A saved old developer text still shows | "is the guest text when the saved description is the old developer text" (3 spellings); editor tests, loaded and still loading |
| Wrong language | "follows the site language" (9 values); `siteHostRouting` "writes the calendar text in the language of the site"; `websiteSiteProperties` "... of another property in the language of the site" |
| Past days lose grey or become clickable after sending | `QuoteAvailabilitySection` "keeps past days disabled and grey before, during and after sending" |
| Check-out shows the late time, seconds or "by undefined" | `websiteClockTimes`: Panorama site, house rules, Elite facts and arrival text, "leaves the check-out line out when the listing has no check-out time" |
| Booking requests rejected because the house rules fingerprint changed | the fingerprint still reads `till \|\| from` like `websiteGuestHouseRules.js:43`: "keeps the house rules fingerprint equal to the one the backend builds" now runs with from 07:00 and till 08:00; `guestHouseRulesParity` stays green |
| Money format drift | `formatSiteMoney`: whole, cents, zero, missing, GBP, USD, JPY, model base rate and Elite price; quote panel and sent panel tests expect "€810", the request page "€850", the properties home "€555 for 7 nights" |
| The host dashboard stops loading the user | `siteHostRouting` "is loaded on the host dashboard"; `UserContext` "loads the signed-in Domits user by default" |
| A public site still calls Auth | `siteHostRouting` "is not loaded on a site host / the live view"; `UserContext` "asks Amplify nothing ..."; `GetUserInfo` "gives no attributes and logs nothing ..." |

The static page bundle (`backend/prerender`) was built after the B2, B4 and B5 steps and on the final branch. The golden page is unchanged, and the bundle is 103 KB, against 102 KB on the base.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (10/10) | websiteCalendarSectionConfig.js, first draft | Importing `src/content/*.json` put 445 KB of app copy into the PropertyHandler static bundle (102 KB to 536 KB) | Fixed before 0b24928ab: the four texts sit in the calendar config |
| P2 (9/10) | eliteSitePropertyRequestDetails.js:80 | The fingerprint covers `till \|\| from`, the guest reads `from`: a host who changes only `checkOut.from` while a guest fills the form is not caught | Accepted, the fix is in the backend (`websiteGuestHouseRules.js:43`), out of scope; the host still accepts every request |
| P3 (8/10) | AvailabilityCalendarPreview.jsx | `propertyTitle` no longer read after B2 | Removed in 28e27a88b |
| P3 (7/10) | buildWebsiteTemplateModel.js | `stay.checkOutLabel` (fingerprint, structured data) next to `stay.checkOutTime` (shown) | Accepted; renaming the label is a follow-up |
| P3 (7/10) | QuotePanel.jsx | One breakdown can mix "€190" and "€50.50" | Accepted, the agreed rule |
| P3 (6/10) | App.js | The surface is read when App renders, so moving in-app from a site into the dashboard would not load the user | Accepted, no such link exists; the header has the same limit |
| P3 (6/10) | WebsiteEditorPageSupport.jsx:464 | The editor base model is English, so a non-English site would show the English default in the editor | Accepted, no such site exists |
| P3 (6/10) | formatSiteMoney.js | An unknown currency code throws, as before | Accepted, our services only send EUR |
| Note | full suite run b6c | Two editor page tests timed out once under load | Passed alone and on the rerun, untouched by this diff |

## Not in scope

- The backend fingerprint and the structured data `checkoutTime`, which keeps the latest check-out (`till`) as schema.org defines it.
- The legend and status pills of the older calendar layout (Trust Signals, Experience Journey); they are not on any live template.
- Host-side money formats (`website/kpis`), and any backend, database or AWS change.
