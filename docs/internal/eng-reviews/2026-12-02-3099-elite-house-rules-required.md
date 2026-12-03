# #3099 Require the house rules of a website booking request, behind a setting (server)

Branch: `elite-site-house-rules-required`, from `acceptance` after #4111. Issue: #3099. Reviewed commits: 32b6d45aa and 5238b64f1, then 51da07cdc, 5a005732c and 41522045e after a separate review, 367dc1e65 after a team review, and 2e3d0856e for the split, each before it was made. Result: no blocking findings left.

The server can refuse a website booking request without the acceptance of the listing's house rules, or with the acceptance of another list. The refusal is behind the setting `WEBSITE_BOOKING_REQUESTS_REQUIRE_HOUSE_RULES`, off by default. The page side (the box on the quote panel, the fingerprint the pages send, the messages) moved on 2026-12-03 to `elite-site-house-rules-box`, with its own record `2026-12-03-3099-elite-house-rules-box.md`. The two can merge in any order; the setting goes on only after both are on `main`. The box is always required when the listing has house rules; the setting only decides whether the server refuses.

```
published listing (site.publishedPropertySnapshot, or the property's snapshot of the current publish)
        │                                                       │
        ▼ quote route (PropertyHandler)                        ▼ render answer (same snapshot), page side in elite-site-house-rules-box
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
| P1 (9/10) | General-Bookings, shared Lambda | The backend reaches www at the merge to `acceptance`, the web app only with the release from `main`; a refusal that is on at once would refuse every request for a listing with house rules from a live site that has no box yet. | Closed: the refusal is behind `WEBSITE_BOOKING_REQUESTS_REQUIRE_HOUSE_RULES`, on only for exactly `true`, off by default; both states are tested, and the runbook says to turn it on once this change and the page side are on `main` and live on www. |
| P1 (9/10) | websiteQuoteService.js | The quote service reads prices and availability live, but the page shows the house rules of the published listing; deciding from live data would ask for house rules the guest never saw after the host changed them without publishing. | Closed: the quote route passes the rules and times of the published listing, for the site's own property and for the others, in single and batch quotes. A test changes the live data after a publish and the token keeps following the published listing. |
| P2 (9/10) | websiteGuestHouseRules.js | The server can't import the page's code; a second implementation can drift from it. | Closed: `guestHouseRulesParity.test.js` compares the server list with the request form over more than 400 listings, times included. The fingerprint is pinned for one shared set of listings in `websiteGuestHouseRules.test.js` here and in the page test of `elite-site-house-rules-box`, so both sides give the same values. |
| P2 (9/10) | websiteQuoteService.js | Quote tokens signed before this change have no field. | Closed: an absent field means no house rules; the fields are only signed for a listing with house rules, so the token of a listing without house rules is the same as before byte for byte. |
| P3 (7/10) | websiteGuestHouseRules.js | The request form shows a box for a listing with only check-in and check-out times, where the server asked for nothing (separate review). | Fixed in 5a005732c: the server counts the times too, as the form does (`checkIn.from`, `checkOut.till` or else `checkOut.from`, spaces collapsed). Almost every listing has a time, so with the setting on almost every request needs the acceptance; the page asks for it on those listings already. |
| P1 (9/10) | websiteQuoteService.js | The token said only `requiresHouseRules: true`: a guest who ticked the box for the old list after the host published other house rules was accepted (separate review). | Fixed in 41522045e: the token signs `houseRulesFingerprint`, made from the rule names and values and the times, not from the shown text; with the setting on, a body fingerprint that differs or is missing is 422 `house_rules_changed`. Tokens without the field ask only for the acceptance. The page sends the fingerprint from `elite-site-house-rules-box`. |
| P2 (9/10) | publicSiteBookingRequestService.js | The check ran before the idempotency lookup, so after the setting was turned on an identical retry of a stored request was refused (separate review). | Fixed in 51da07cdc: the check runs only for a new request, after the lookup and before the price check. |
| P2 (9/10) | publicSiteBookingRequestService.js | The booking re-quoted but did not check whether the house rules changed since the quote (team review). | Fixed in 367dc1e65: with the setting on, a live quote that signs another fingerprint is 422 `house_rules_changed`; an unreadable live token is 503. A token from before this change, or a host who removes all house rules, is also asked to reload; tokens live 30 minutes and the setting goes on days later. |
| P3 (7/10) | websiteGuestHouseRules.js | The fingerprint is built twice, on the server and on the page. | Accepted: both branches test the same pinned values; once both are merged, one test can compare the two directly. |
| P3 (6/10) | websiteGuestHouseRules.js | The fingerprint has 32 bits; two lists of one listing can share one, about once in four billion changes. | Accepted: such a request is then taken as before this change. |
| P3 (7/10) | publicSiteBookingRequestService.js | A page without the fingerprint (the request page of #4111, or a cached page) sends the acceptance without one. | Accepted: with the setting on it is refused as `house_rules_changed` and a reload fixes it; the setting goes on only after both branches are on `main`. |
| P2 (8/10) | the pull request | 1147 lines, above the limit of 1000. | Split in 2e3d0856e: the page side moved to `elite-site-house-rules-box`. Each is safe alone: the server does nothing new while the setting is off, and the current server ignores the fields the page sends. |
| Note | runbook | The box is always required when the listing has house rules; the setting only decides whether the server refuses (separate review, on purpose). | Written down in the runbook and both pull requests. |

Checks: server guards broken on purpose, each turned a test red: after the team review 2 of 2 (no live check, a live check without the setting); after the separate review 7 of 7 (no fingerprint comparison, a token without the fingerprint, an older token refused, the check back before the replay lookup, the server without the times in the quote and in the parity test, the server reading the check-out times the other way round); before it 7 of 7 for the signed field and 6 of 6 for the refusal. Web `npm test`: 348 suites and 5235 tests green, 6 skipped as on acceptance. Backend `npm test`: 544 suites green; the five red ones are red on a clean acceptance locally too (`end-to-end.test.js` needs a live database, two suites need AWS credentials, the two `ReviewSystem` repository suites need Node 22, where they are green).

## Not in scope

- Turning the setting on: after this change and `elite-site-house-rules-box` are on `main` and live on www, by the runbook `docs/internal/tools/website_house_rules_requirement_runbook.md`.
- The website builder preview shows the house rules of the live listing, the server those of the published one; a host who tests booking in the preview after changing the rules can be refused there.
