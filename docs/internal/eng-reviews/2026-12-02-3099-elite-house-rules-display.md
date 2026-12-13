# #3099 Show the house rules of the Elite property page as the request form lists them

Branch: `elite-site-house-rules-display`, from `acceptance`. Issue: #3099. Reviewed commits: 236dd2cba, then ad06a8e74 after #4064 was merged, then afa0e455c, e48960769 and 61634fbff after a review of the pull request. Result: no blocking findings left.

The Elite property page and the Elite accommodation page read their house rules from the labels of `buildPolicyHighlights`, which knows only the boolean `true`: `PetsAllowed: "true"` read as "No pets", and `CookingAllowed`, `SuitableForChildren` and `SuitableForInfants` set to off showed nothing. The page now reads the listing's own rules, and the page and the request form take every house rule they name from one function, `readGuestHouseRules` in `eliteGuestHouseRules.js`.

```
listing rules (propertyDetails.rules)
        │  buildWebsiteTemplateModel: policies.rules, the list as it came; all, featured, summary and the trust cards unchanged
        ▼
readGuestHouseRules(rule)  ◀── one function for both
        │  name trimmed, parseHouseRules, cooking from parsePropertyRules, "true" and "false" read as true and false
        │  ▶ { label, flag, text }: text in the words the guest reads ("No pets", "Not suitable for children",
        │                           "Quiet hours enforced", "Max guests limit: 4"), empty for what the guest may do
        ├──▶ request form, listRequestHouseRules: each text once, then check-in and check-out
        └──▶ property page, listEliteHouseRules, rule by rule:
                 a rule the form reads   ▶ its text; on with nothing to forbid ▶ "Suitable for children",
                                           "Suitable for infants", "Cooking allowed" as before, left out when
                                           another name of the rule forbids it
                 any other rule that is on ▶ its POLICY_RULE_CONFIG label (safety items, parking, cancellation
                                           policy) or its name in words
                 each text once, in the order of the rules
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (9/10) | eliteSitePageContent.js:186 | A rule name with spaces, `" CookingAllowed ": true` next to `CookingAllowed: false`, showed "Cooking allowed" and "No cooking": the padded name took the other path and missed the check against the restriction (second review). | Fixed in 236dd2cba by keeping such names off the other path, and since e48960769 by reading the trimmed name as the rule itself. |
| P3 (9/10) | eliteGuestHouseRules.js:32 | A ban under a name with spaces, `" PetsAllowed ": false`, showed nothing on the page and the form, where the old page showed "No pets"; a test locked in the empty result (review of the pull request). | Fixed in e48960769: `readGuestHouseRules` trims the name, so both show "No pets", and the test expects it. The check that kept such names off the other path changed nothing any more and is gone. |
| P2 (10/10) | eliteSitePropertyRequestDetails.js:46 | SonarCloud S7727 failed the quality gate on `ruleList.flatMap(readGuestHouseRules)`; the same form stood in `eliteSitePageContent.js:203`. | Fixed in afa0e455c: both call it through a callback; nothing shown changes, because the function takes one argument. |
| P3 (9/10) | eliteSitePageContent.js:215 | Doubles were removed without case, so a rule named `NO_PETS` ("NO PETS") hid "No pets"; the form compares the exact text (second review). | Fixed in 236dd2cba: the exact text, as the form does. |
| P3 (9/10) | eliteSitePageContent.js:195 | A rule named `_` set to `"true"` gave an empty card (second review). | Fixed in 236dd2cba: a name that is empty in words shows nothing. |
| P3 (8/10) | eliteGuestHouseRules.js:1 | The words of the request form were a copy of `eliteSitePropertyRequestDetails.js` of #4064 until #4064 was merged. | Fixed in ad06a8e74: the form takes its house rules from `readGuestHouseRules` and the copy is gone. |
| P3 (9/10) | eliteSitePageContent.js:167 | `humanizeRuleName` repeats `humanizeCamelCase` of `buildWebsiteTemplateModel.js:103`. | Accepted: the shared file keeps its own; sharing it means changing code other templates use. |
| P3 (7/10) | eliteSitePageContent.js:22 | The icons hang on the labels of `parseHouseRules` ("Children allowed"); a new label there shows the general icon. | Accepted: the tests check every word, and since 61634fbff also the icons of the bans on children, infants and cooking (review of the pull request). |
| P3 (7/10) | WebsitePublicSitePage.jsx:498 | The request form gets the rules through the `propertyRules` prop from the property snapshot, the page through `model.policies.rules` built from the same snapshot: two paths to the same list. | Accepted: the same data today; moving the form to the model is a change of its own. |

Decided: with the rule on, the page keeps "Suitable for children", "Suitable for infants" and "Cooking allowed" as before, so nothing hosts see now disappears; the request form does not list them, because they are not restrictions.

Checks: each kind of rule `parseHouseRules` knows, and cooking, with `true`, `false`, `"true"` and `"false"` on the rendered page; the page against the request form over 10222 lists of one or two rules before the merge, and a test that every house rule of the request form shows on the page in its words and order; 12 of 12 guards broken on purpose turned a test red; the shared function broken once on purpose ("No children") turned the tests of the request form and of the property page red, 7 tests; dropping cooking on the page alone turned the order test red; reading the name without trimming turned 4 tests of the form and the page red; leaving out the icon of infants turned the icon test red. Web `npm test`: 342 suites and 5101 tests green, 6 suites skipped as on acceptance.

## Not in scope

- The "Arrival and policies" trust card of the Elite home page and the Trust Signals template still reads `buildPolicyHighlights`, so `PetsAllowed: "true"` says "No pets" there; that copy is shared and the host can edit it.
- The domits.com listing page (`ListingDetails.js`, `listingdetails/views/propertyContainer.js`) and the host reservation details (`HostReservationDetails.js`) show a `"true"` or `"false"` text as "Pets allowed: false" instead of a restriction.
- The custom house rules of a listing (`customRules` in the snapshot) are not shown on the page or on the request form.
- `PropertyHandler` `updateHouseRules` writes `PartiesEventsAllowed` and `QuietHoursStart`, names `parseHouseRules` does not know; no web client calls it.
- A new rule in `POLICY_RULE_CONFIG` with `invert` that `parseHouseRules` does not read would show its "No ..." label when on; the three such rules today are all read by it.
- `policies.all`, `featured` and `summary` are no longer read by any page; they stay in the shared model.
