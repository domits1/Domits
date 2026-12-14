# #3099 Guest fixes on the host websites (B2 to B6)

Branch: `3099-elite-site-guest-fixes`, base `acceptance`. Issue: #3099. Reviewed commits: 0b24928ab to e8ba719fa, then bdff31152 to fd2f03312 after a second review in two rounds, then the check-out time commits from ca2cff567 on, each before it was made. Result: no blocking findings left open. The static page bundle (`backend/prerender`) still produces its golden page and is 103 KB, against 102 KB on the base.

## What changed

- B2: the developer text above the calendar is gone. Every site shows a short guest text in en, nl, de or es, following the site's `primaryLocale` from the render payload (anything else reads as en; the builder writes `en` today). Without a price panel it shows a second, read-only guest text. A host's own text still wins. A saved text equal to one of the three old developer texts counts as not set, on the site and in the editor.
- B3: while a request is sending and after it was sent, every calendar cell is disabled, past days stay grey, reserved days stay marked and the chosen range stays visible.
- B4: `rendering/siteStayTimes.js` gives the shown times as HH:MM: `checkIn.from`, and `checkOut.till`, the end of the check-out window, or `checkOut.from` when no till is stored. The page, the house rules fingerprint on both sides and the structured data read the same check-out time. An empty time hides its line.
- B5: `rendering/formatSiteMoney.js` formats every price on the site: en-GB, the booking currency (trimmed, EUR when none), no decimals for whole amounts, two otherwise ("€2,733", "€2,450.50").
- B6: inside the router, from the current route, the Domits user is not loaded on a public website page (`/website-live`, `/website-preview` in any letter case, and any path of a site host except the user routes `/hostdashboard`, `/guestdashboard`, `/login`, `/register`, `/employeechat`, `/team/accept`). `UserProvider` reports loading from the render in which loading becomes allowed. `GetUserInfo` gives `{}` without a user. The public live page reads and sends no cached Cognito token; the host preview keeps its session.

## What could go wrong and how it is closed

| Risk | Closed by |
|---|---|
| The host's own calendar text is replaced | `websiteGuestCalendarText` "is the description the host wrote when there is one"; editor "keeps the calendar text the host wrote" |
| A site keeps a developer text | "is the guest text on an Essentials site", "... on an Elite site with site pages", "... when the saved description is the old developer text" (4 spellings); editor tests, loaded and still loading |
| Wrong language, or a price text without a price panel | "follows the site language" (9 values); "is the read-only guest text in %p when the site has no price panel"; `siteHostRouting` "writes the calendar text in the language of the site" |
| Past days lose grey or become clickable after sending | `QuoteAvailabilitySection` "keeps past days disabled and grey before, during and after sending" |
| Check-out shows the start of the window, seconds or "by undefined" | `websiteClockTimes` with from 08:00 and till 10:45: Panorama site, house rules, Elite facts and arrival text; a from-only listing; the empty line |
| Requests rejected because the house rules fingerprint changed | "keeps the house rules fingerprint equal to the one the backend builds" with from 08:00 and till 10:45, signed as 10:45; the shared row "a check-out window, by its latest time"; `guestHouseRulesParity` |
| Money format drift | `formatSiteMoney` (whole, cents, zero, missing, GBP, USD, JPY, " eur "); quote and sent panel "€810", request page "€850", properties home "€555 for 7 nights" |
| The dashboard loses its user | `siteHostRouting` "is loaded on the host dashboard of Domits / of a site host", "is loaded when the live view moves on to the host dashboard"; `UserContext` "is loading at once when loading the user becomes allowed" |
| A public site still calls Auth | "is not loaded on a site host / the live view / the live view written in mixed case"; `UserContext` "asks Amplify nothing ..."; `GetUserInfo` "gives no attributes and logs nothing ..." |
| The public page sends a cached token | `websitePropertyServiceHostSession` "reads and sends no cached visitor token from the public site"; `WebsitePublicSitePage` passes `publicVisitor` |

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (10/10) | websiteCalendarSectionConfig.js, first draft | `src/content/*.json` put 445 KB of app copy into the PropertyHandler static bundle | Fixed before 0b24928ab: the texts sit in the calendar config |
| Blocking (second review) | App.js, directBookingWebsiteSurface.js | The public site check was case-sensitive unlike the router, and a site host's `/hostdashboard` ran without the user | Fixed in bdff31152: `isPublicWebsitePage`, case-insensitive, never for the user routes |
| Second review | App.js, UserContext.js | Decided above the router, so a same-tab move to the dashboard could redirect before the user loaded | Fixed in bdff31152: decided inside the router; `isLoading` is `loadsUser && isLoading` |
| Second review | WebsitePublicSitePage.jsx, websitePropertyService.js | The public page read a cached Cognito token and sent it with calendar requests | Fixed in aa87ce974 (`publicVisitor`); a signed-in host on the live site no longer gets iCal and override dates merged in |
| Second review | websiteCalendarSectionConfig.js, formatSiteMoney.js:15 | The single old sentence still showed as an override; " EUR " threw | Fixed in 8d4a43307 and 7afbaa5e1 |
| Second review | websiteCalendarSectionConfig.js, templateSharedSections.jsx | Guests read the price text with the price panel off | Fixed in 2de2ba88d at render, editor values untouched; previews follow the host's panel setting |
| P2 (9/10) | eliteSitePropertyRequestDetails.js:80 | The fingerprint covers `till \|\| from`, the guest read `from`: a change of `from` alone was not detected | Fixed: the page shows `till \|\| from` as well, so the guest reads the time the fingerprint covers |
| Second review | WebsiteEditorPageSupport.jsx:79, :464 | The editor builds its model without the site's `primaryLocale` | Not done: the site summary loads in parallel and is awaited only after the base model is built, so it needs a rebuild; no non-English site exists yet |
| P3 | directBookingWebsiteSurface.js, buildWebsiteTemplateModel.js, QuotePanel.jsx | The user routes are a hand list; `stay.checkOutLabel` (fingerprint, structured data) sits next to `stay.checkOutTime`; a breakdown can mix "€190" and "€50.50" | Accepted: only site hosts use the list; rename is a follow-up; the agreed rule |
| Second review, round 2 | directBookingWebsiteSurface.js:40 | A mixed-case live path still mounted the Domits header, whose mount effect asks Auth for the user | Fixed in fd2f03312: the surface check lower-cases the path |
| Not taken over | directBookingWebsiteSurface.js | Raw paths such as `/login/help` or a percent-encoded `/%68ostdashboard` | Paths nobody uses |
| Not taken over | UserContext.js | Stale user state after a dashboard, site, dashboard round trip | The user was loaded once per app start before this branch too |
| Not taken over | websiteCalendarSectionConfig.js | A host text equal to the exact default sentence is swapped for the read-only text | That text is the default |
| Note | hostPropertyUtils.js:570 | The listing editor calls `checkOut.till` "late check-out" in one validation message | The site reads from and till as one check-out window (CheckOutFrom, CheckOutTill) |
| Not taken over | buildWebsiteTemplateModel.js | Cents of a fractional base rate are cut before formatting | Existing truncation; the pricing schema stores integers |
| Not taken over | formatSiteMoney.js | KWD shows three decimals | Correct for that currency; sites quote in EUR only today |
| Note | buildStaticSiteMetadata.js | Structured data `checkoutTime` reads `till` | The same time as the page and the fingerprint, the latest check-out in schema.org terms |
| Note | full suite run b6c | Two editor page tests timed out once under load | Passed alone and on every later run |

## Not in scope

- Backend, database and AWS changes; reading the header and footer decision (`resolveDirectBookingWebsiteSurface`) again on in-app moves, it is read once when App renders.
- The legend and status pills of the older calendar layout (Trust Signals, Experience Journey), and the host-side money formats in `website/kpis`.
