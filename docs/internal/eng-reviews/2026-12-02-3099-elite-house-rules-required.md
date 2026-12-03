# #3099 Require the house rules of a website booking request, behind a setting

Branch: `elite-site-house-rules-required`, on `elite-site-house-rules-display` (#4111). Issue: #3099. Reviewed commits: 32b6d45aa, 5238b64f1, 80b576657, then 51da07cdc, 5a005732c, 41522045e and a7b6e029c after a separate review, and 1716c6059 and 367dc1e65 after a team review, each before it was made. Result: no blocking findings left.

A guest who books through a direct booking website now sees the house rules of the listing with a box to accept them, on the quote panel of a website with one property as on the request page, and the server can refuse a request without the acceptance, or with the acceptance of another list. The refusal is behind the setting `WEBSITE_BOOKING_REQUESTS_REQUIRE_HOUSE_RULES`, off by default. The box itself is always required when the listing has house rules, check-in and check-out times included; the setting only decides whether the server refuses.

```
published listing (site.publishedPropertySnapshot, or the property's snapshot of the current publish)
        │                                                       │
        ▼ quote route (PropertyHandler)                        ▼ render answer (same snapshot)
listGuestHouseRules(rules, checkIn)  ◀── same list ──▶  listRequestHouseRules on the page (rules and times)
fingerprintGuestHouseRules           ◀── same value ─▶  fingerprintRequestHouseRules
        │  list ▶ token { ..., requiresHouseRules: true,        │  list ▶ box on the quote panel and the request page
        │         houseRulesFingerprint }                       │  ticked ▶ acceptsHouseRules: true + houseRulesFingerprint
        │  empty ▶ token as before                              │
        ▼                                                       ▼
POST /public/sites/{siteId}/bookings (General-Bookings)
        idempotency key stored ▶ replay as before (no house rules check)
        new request, setting "true", requiresHouseRules:
            not acceptsHouseRules === true ▶ 422 house_rules_not_accepted
            token fingerprint and a body fingerprint that differs or is missing ▶ 422 house_rules_changed
            (both before the price check)
            live quote of the published listing signs another fingerprint than the token ▶ 422 house_rules_changed
            (after the price check, before anything is stored)
        anything else ▶ as before
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | General-Bookings, shared Lambda | The backend reaches www at the merge to `acceptance`, the web app only with the release from `main`; a refusal that is on at once would refuse every request for a listing with house rules from a live site that has no box yet. | Closed: the refusal is behind `WEBSITE_BOOKING_REQUESTS_REQUIRE_HOUSE_RULES`, on only for exactly `true`, off by default; both states are tested, and the runbook says to turn it on once the web app with the box is live on www. |
| P1 (9/10) | websiteQuoteService.js | The quote service reads prices and availability live, but the page shows the house rules of the published listing; deciding from live data would ask for house rules the guest never saw after the host changed them without publishing. | Closed: the quote route passes the rules of the published listing (propertyController.js:126), for the site's own property and for the others, in single and batch quotes. A test changes the live data after a publish and the token keeps following the published listing. |
| P2 (9/10) | websiteGuestHouseRules.js | The server can't import the web app's `readGuestHouseRules`; a second implementation can drift from it. | Closed: `guestHouseRulesParity.test.js` in the web suite imports the server function and compares it with `readGuestHouseRules` over 356 rule lists (every name the page reads, with spaces, other cases and unknown names, and every kind of value). |
| P2 (9/10) | websiteQuoteService.js:376 | Quote tokens signed before this change have no field. | Closed: an absent field means no house rules; the field is only signed when it is `true`, so the token of a listing without house rules is the same as before byte for byte. |
| P3 (8/10) | bookingRequestErrorCopy.js:42 | A page opened before the host publishes new house rules shows no box, while the quote after the publish asks for them. | Accepted: the refusal shows over the form, on the panel and on the request page, and tells the guest to reload the page; the box is not the place, because it is not there. A page that shows other house rules than the published ones is now refused as `house_rules_changed` (below). |
| P3 (7/10) | QuoteAvailabilitySection.jsx:20 | The shared booking panel imports the house rule list from the Elite template folder. | Accepted: no cycle; moving the request details helpers to `rendering/booking` is a change of its own. |
| P3 (7/10) | eliteSitePropertyRequestDetails.js | The request form also shows a box for a listing with only check-in and check-out times, where the server asks for nothing. | Fixed in 5a005732c after a separate review: the server counts the times too, as the form does (`checkIn.from`, `checkOut.till` or else `checkOut.from`, spaces collapsed); the parity test builds the form's model from each listing. Almost every listing has a time, so with the setting on almost every request needs the acceptance; the page asks for it on those listings already. |
| P1 (9/10) | websiteQuoteService.js | The token said only `requiresHouseRules: true`: a guest who ticked the box for the old list after the host published other house rules was accepted (separate review). | Fixed in 41522045e and a7b6e029c: the token signs `houseRulesFingerprint`, the page sends the fingerprint of the list it showed with the acceptance, and with the setting on a different or missing one is 422 `house_rules_changed`, shown as "The house rules have changed, please reload the page.". The fingerprint is made from the rule names and values and the times, not from the shown text, so a change of wording or language does not change it. Tokens without the field ask only for the acceptance, as before. |
| P2 (9/10) | publicSiteBookingRequestService.js | The check ran before the idempotency lookup, so after the setting was turned on an identical retry of a stored request was refused (separate review). | Fixed in 51da07cdc: the check runs only for a new request, after the lookup and before the price check. |
| P3 (7/10) | eliteSitePropertyRequestDetails.js | The fingerprint is built twice, on the server and on the page, because the page can't import server code. | Accepted: `guestHouseRulesParity.test.js` compares both over more than 400 listings and checks that two different shown lists never share a fingerprint; the request page test compares what it sends with the server function. |
| P3 (6/10) | websiteGuestHouseRules.js | The fingerprint has 32 bits; two lists of one listing can share one, about once in four billion changes. | Accepted: such a request is then taken as before this change. |
| P3 (7/10) | publicSiteBookingRequestService.js | A page from before the fingerprint (the request page of #4111 on www, or a cached page) sends the acceptance without one. | Accepted: with the setting on it is refused as `house_rules_changed` and a reload fixes it; the setting goes on only after this web app is live. |
| P2 (9/10) | QuoteAvailabilitySection.jsx | The box stayed ticked when the rules behind the same shown text changed (team review). | Fixed in 1716c6059: the panel and the request page untick it when the fingerprint or the text changes. |
| P2 (9/10) | publicSiteBookingRequestService.js | The booking re-quoted but did not check whether the house rules changed since the quote (team review). | Fixed in 367dc1e65: with the setting on, a live quote that signs another fingerprint is 422 `house_rules_changed`; an unreadable live token is 503. A token from before this change, or a host who removes all house rules, is also asked to reload; tokens live 30 minutes and the setting goes on days later. |
| Note | QuoteAvailabilitySection.jsx | The box is always required when the listing has house rules; the setting only decides whether the server refuses (separate review, on purpose). | Written down in the runbook and the pull request. |

Checks: guards broken on purpose, each turned a test red: after the team review 4 of 4 (the panel and the request page unticking on the text only, no live check, a live check without the setting); after the separate review 10 of 10 (no fingerprint comparison, a token without the fingerprint, an older token refused, the page not sending the fingerprint, the page fingerprint without the times, no message for `house_rules_changed`, the check back before the replay lookup, the server without the times in the quote and in the parity test, the server reading the check-out times the other way round); before it 7 of 7 for the signed field (the server function three ways, a field signed when false, the main property without its published rules, another property with the main property's rules, the rules not passed on), 6 of 6 for the refusal (always on, never on, any value turning it on, the token field ignored, `"true"` as text counting as acceptance, another status), 6 of 6 for the panel (no box, no check before sending, the acceptance not sent, a box that stays ticked after a change, rules not read from the model, the refusal without its message). Web `npm test`: 348 suites and 5247 tests green, 6 skipped as on acceptance. Backend `npm test`: 543 suites green; the five red ones are red on a clean acceptance locally too (`end-to-end.test.js` needs a live database, two suites need AWS credentials, the two `ReviewSystem` repository suites need Node 22, where they are green).

## Not in scope

- Turning the setting on: after the web app with the box is live on www, by the runbook `docs/internal/tools/website_house_rules_requirement_runbook.md`.
- The website builder preview shows the house rules of the live listing, the server those of the published one; a host who tests booking in the preview after changing the rules can be refused there.
- Moving the house rule helpers of the request form to `rendering/booking`.
