# #3099 Require the house rules of a website booking request, behind a setting

Branch: `elite-site-house-rules-required`, on `elite-site-house-rules-display` (#4111). Issue: #3099. Reviewed commits: 32b6d45aa, 5238b64f1, 80b576657, each before it was made. Result: no blocking findings.

A guest who books through a direct booking website now sees the house rules of the listing with a box to accept them, on the quote panel of a website with one property as on the request page, and the server can refuse a request without the acceptance. The refusal is behind the setting `WEBSITE_BOOKING_REQUESTS_REQUIRE_HOUSE_RULES`, off by default.

```
published listing (site.publishedPropertySnapshot, or the property's snapshot of the current publish)
        │                                                       │
        ▼ quote route (PropertyHandler)                        ▼ render answer (same snapshot)
hasGuestHouseRules(rules)  ◀── same answer ──▶  readGuestHouseRules on the page and in listRequestHouseRules
        │  true ▶ token { ..., requiresHouseRules: true }       │  rules ▶ box on the quote panel and the request page
        │  false ▶ token as before                              │  ticked ▶ acceptsHouseRules: true
        ▼                                                       ▼
POST /public/sites/{siteId}/bookings (General-Bookings)
        setting "true" and requiresHouseRules and not acceptsHouseRules === true
            ▶ 422 house_rules_not_accepted, before anything is read or stored
        anything else ▶ as before
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | General-Bookings, shared Lambda | The backend reaches www at the merge to `acceptance`, the web app only with the release from `main`; a refusal that is on at once would refuse every request for a listing with house rules from a live site that has no box yet. | Closed: the refusal is behind `WEBSITE_BOOKING_REQUESTS_REQUIRE_HOUSE_RULES`, on only for exactly `true`, off by default; both states are tested, and the runbook says to turn it on once the web app with the box is live on www. |
| P1 (9/10) | websiteQuoteService.js | The quote service reads prices and availability live, but the page shows the house rules of the published listing; deciding from live data would ask for house rules the guest never saw after the host changed them without publishing. | Closed: the quote route passes the rules of the published listing (propertyController.js:126), for the site's own property and for the others, in single and batch quotes. A test changes the live data after a publish and the token keeps following the published listing. |
| P2 (9/10) | websiteGuestHouseRules.js | The server can't import the web app's `readGuestHouseRules`; a second implementation can drift from it. | Closed: `guestHouseRulesParity.test.js` in the web suite imports the server function and compares it with `readGuestHouseRules` over 356 rule lists (every name the page reads, with spaces, other cases and unknown names, and every kind of value). |
| P2 (9/10) | websiteQuoteService.js:376 | Quote tokens signed before this change have no field. | Closed: an absent field means no house rules; the field is only signed when it is `true`, so the token of a listing without house rules is the same as before byte for byte. |
| P3 (8/10) | bookingRequestErrorCopy.js:42 | A page opened before the host publishes new house rules shows no box, while the quote after the publish asks for them. | Accepted: the refusal shows over the form, on the panel and on the request page, and tells the guest to reload the page; the box is not the place, because it is not there. |
| P3 (7/10) | QuoteAvailabilitySection.jsx:20 | The shared booking panel imports the house rule list from the Elite template folder. | Accepted: no cycle; moving the request details helpers to `rendering/booking` is a change of its own. |
| P3 (7/10) | eliteSitePropertyRequestDetails.js | The request form also shows a box for a listing with only check-in and check-out times, where the server asks for nothing. | Accepted: the server never asks for more than the page shows, which is the safe side. |

Checks: guards broken on purpose, each turned a test red: 7 of 7 for the signed field (the server function three ways, a field signed when false, the main property without its published rules, another property with the main property's rules, the rules not passed on), 6 of 6 for the refusal (always on, never on, any value turning it on, the token field ignored, `"true"` as text counting as acceptance, another status), 6 of 6 for the panel (no box, no check before sending, the acceptance not sent, a box that stays ticked after a change, rules not read from the model, the refusal without its message). Web `npm test`: 343 suites and 5111 tests green, 6 skipped as on acceptance; one run had `siteHostRouting.test.jsx` red on a timing test that mocks the quote panel and passed three times alone and in the next full run. Backend `npm test`: green except the five suites that are red on acceptance too.

## Not in scope

- Turning the setting on: after the web app with the box is live on www, by the runbook `docs/internal/tools/website_house_rules_requirement_runbook.md`.
- The website builder preview shows the house rules of the live listing, the server those of the published one; a host who tests booking in the preview after changing the rules can be refused there.
- A request stored before the setting is turned on, whose answer was lost and which is retried after it without the acceptance, is refused instead of replayed.
- Moving the house rule helpers of the request form to `rendering/booking`.
