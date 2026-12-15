# #3194 Direct booking rate plan page shows the host's own rate

Branch: `3194-rate-plan-copy`, base `acceptance`. Issue: #3194. Reviewed commits: 2781478a3 and cd801f657, each before it was made. Result: no blocking findings.

The page under Settings, Rate Plans, Direct Booking still showed "x 4.9%" and an annual revenue tier table from the old plan (#3839). Stefan's model is Essentials 4.9% and Elite 4.5% per reservation, only over the nights, paid by the host, no Domits fee for the guest, Stripe costs included. The page now loads the host's website plan with `GET /website/rate-plan`, shows that plan's rate as "Your rate", lists both plan rates with the host's plan marked, and works out the examples at the host's rate. The tier table and its helpers and CSS are gone. Copy in en, nl, de and es.

The shown rate is the charged rate: the page and the commission read the plan with the same scope (`applyCurrentWebsitePlanScope` in `PropertyHandler/data/repository/directBookingWebsiteRatePlanRepository.js` and in `General-Bookings-CRUD-Bookings-develop/data/websitePlanRepository.js`), no current plan means Essentials in both, and the examples round half cents up with 490 and 450 basis points like `backend/functions/.shared/directBookingCommission.js`.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (8/10) | PropertyHandler/business/service/directBookingWebsiteRatePlanService.js:228 | `getCurrentPlan` creates an Essentials row when the host has no current plan, so opening this page can write that row | Accepted: the website plan page already does this, and no row and an Essentials row both give 4.9% |
| P3 (7/10) | HostSettingsDirectBookingRatePlan.jsx:26 | An expired login shows the general load error, not "log in again" | Accepted: the error asks for a reload, which leads to the login |
| Should fix (second review) | HostSettingsDirectBookingRatePlan.jsx:23 | An answer without a known plan (empty body, unknown name) showed 4.9% | Fixed in cd801f657: it shows the load error |
| Should fix (second review) | HostSettingsDirectBookingRatePlan.jsx:15 | The page keeps showing 4.5% when a scheduled Elite downgrade takes effect while it is open | Not taken over: the rate of a booking is fixed when the host accepts it, and every visit loads the plan again |
| Minor (second review) | HostSettingsDirectBookingRatePlan.test.jsx | No test for the loading state; locale tests built their expectation with the page's own formatter and copy; the rounding test had no exact half cent | Fixed in cd801f657 |

## Not in scope

- One place for the rates in web and backend: they are separate workspaces, so the web keeps its own 490/450 and the tests pin both values.
- The hub card text ("All-in reservation fee", "No additional transaction fee") stays; it is still true.
