# #3099 Ask the guest to accept the house rules on the quote panel and send their fingerprint (page)

Branch: `elite-site-house-rules-box`, from `acceptance`. Issue: #3099. The page side of the house rules, moved out of #4115 on 2026-12-03 to keep each pull request under 1000 lines. Its commits were reviewed on #4115 (80b576657, a7b6e029c, 1716c6059) and again here (e2423c40f, c18effa0f, f06e0db7f), each before it was made. Result: no blocking findings.

The quote panel of every template (Panorama Landing, Trust Signals and Experience Journey) shows the house rules of the listing, check-in and check-out times included, with a box to accept them, and does not send the request before the box is ticked. The panel and the request page of an Elite website send `houseRulesFingerprint`, the fingerprint of the list they showed, with the acceptance, untick the box when the list or its fingerprint changes, and show the server's `house_rules_not_accepted` and `house_rules_changed` as messages. The server side, which signs the fingerprint and can refuse, is #4115. The two can merge in any order; the setting `WEBSITE_BOOKING_REQUESTS_REQUIRE_HOUSE_RULES` goes on only after both are on `main`.

```
model.policies.rules + model.stay times ─▶ listRequestHouseRules ─▶ box on the quote panel / the request page
                                       └▶ fingerprintRequestHouseRules (rule names and values, times)
ticked ─▶ POST /public/sites/{siteId}/bookings { acceptsHouseRules: true, houseRulesFingerprint }
list or fingerprint changes ─▶ box unticked
422 house_rules_not_accepted ─▶ "This property asks you to accept its house rules. Reload the page ..."
422 house_rules_changed ─────▶ "The house rules have changed, please reload the page."
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | websitePublicBookingService.js | The page side may reach www before the server side. | Closed: the current server ignores `houseRulesFingerprint` and stores `acceptsHouseRules` as before; the box only asks the guest to tick it. |
| P2 (9/10) | eliteSitePropertyRequestDetails.js | The page fingerprint must equal the one the server signs, but the page can't import server code and the server side is in another pull request. | Closed: `requestHouseRulesFingerprint.test.js` builds the page model for a set of listings and checks the same pinned values the server branch tests in `websiteGuestHouseRules.test.js`; it also checks that two different shown lists never share a fingerprint. Breaking either side turned its test red. Once both are merged, one test can compare the two directly. |
| P2 (9/10) | QuoteAvailabilitySection.jsx | The box stayed ticked when the rules behind the same shown text changed (team review on #4115). | Fixed in 1716c6059 and here in f06e0db7f: the panel and the request page untick it when the fingerprint or the text changes. |
| P3 (8/10) | bookingRequestErrorCopy.js | A page opened before the host publishes new house rules shows no box or another list. | Accepted: the refusals show over the form, on the panel and on the request page, and tell the guest to reload the page. |
| P3 (7/10) | QuoteAvailabilitySection.jsx | The shared booking panel imports the house rule list from the Elite template folder. | Accepted: no cycle; moving the request details helpers to `rendering/booking` is a change of its own. |
| Note | QuoteAvailabilitySection.jsx | The box is always required when the listing has house rules; the setting only decides whether the server refuses (on purpose). | Written down here, in the runbook of #4115 and in both pull requests. |

Checks: guards broken on purpose on #4115, each turned a test red: 6 of 6 for the panel (no box, no check before sending, the acceptance not sent, a box that stays ticked after a change, rules not read from the model, the refusal without its message), 3 of 3 for the fingerprint (the page not sending it, the page fingerprint without the times, no message for `house_rules_changed`), 2 of 2 for unticking (the panel and the request page unticking on the text only); here, the page fingerprint without the check-out time turned the pinned test red. The code is the same as on #4115 before the split; only the request page test pins the fingerprints instead of calling the server function. Web `npm test`: 351 suites and 5310 tests green, 6 skipped as on acceptance. Backend `npm test` on this branch (no backend change): 558 suites green; the five red ones are red on acceptance locally too.

## Not in scope

- The server side: #4115.
- Turning the setting on: after both are on `main`, by the runbook of #4115.
- Moving the house rule helpers of the request form to `rendering/booking`.
