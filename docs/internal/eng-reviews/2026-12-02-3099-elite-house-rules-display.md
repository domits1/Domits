# fix(website): show the Elite property page house rules as the request form lists them

Pull request: opened after #4064 is merged
Issue: #3099
Reviewed commit: 236dd2cba
Result: no blocking findings

The Elite property page and the Elite accommodation page read their house rules from the labels of `buildPolicyHighlights`, which knows only the boolean `true`: `PetsAllowed: "true"` read as "No pets", and `CookingAllowed`, `SuitableForChildren` and `SuitableForInfants` set to off showed nothing. The page now reads the listing's own rules.

```
listing rules (propertyDetails.rules)
        │  buildWebsiteTemplateModel: policies.rules, the list as it came; all, featured, summary and the trust cards unchanged
        ▼
listEliteHouseRules, rule by rule
        ├─ a rule the request form reads (parseHouseRules, cooking from parsePropertyRules)
        │     readGuestHouseRules ▶ toGuestHouseRule: the words of the form ("No pets", "Not suitable for children", "Quiet hours enforced", "Max guests limit: 4")
        │     on, with nothing to forbid ▶ "Suitable for children", "Suitable for infants", "Cooking allowed" as before,
        │                                  left out when another name of the rule forbids it
        └─ any other rule that is on (true or "true")
              ▶ its POLICY_RULE_CONFIG label (safety items, parking, cancellation policy) or its name in words
        ▼
each text once, in the order of the rules
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (9/10) | eliteSitePageContent.js:192 | A rule name with spaces, `" CookingAllowed ": true` next to `CookingAllowed: false`, showed "Cooking allowed" and "No cooking": the padded name took the other path and missed the check against the restriction (second review). | Fixed before the commit: a name the request form reads never takes the other path. |
| P3 (9/10) | eliteSitePageContent.js:221 | Doubles were removed without case, so a rule named `NO_PETS` ("NO PETS") hid "No pets"; the form compares the exact text (second review). | Fixed before the commit: the exact text, as the form does. |
| P3 (9/10) | eliteSitePageContent.js:201 | A rule named `_` set to `"true"` gave an empty card (second review). | Fixed before the commit: a name that is empty in words shows nothing. |
| P3 (8/10) | eliteGuestHouseRules.js:1 | The words of the request form are a copy of `eliteSitePropertyRequestDetails.js` of #4064, which is not merged yet. | Accepted until #4064 is merged; then the form and the page use this one module and the copy goes, before this pull request opens. |
| P3 (9/10) | eliteSitePageContent.js:167 | `humanizeRuleName` repeats `humanizeCamelCase` of `buildWebsiteTemplateModel.js:103`. | Accepted: the shared file keeps its own; sharing it means changing code other templates use. |
| P3 (7/10) | eliteSitePageContent.js:22 | The icons and the restriction words hang on the labels of `parseHouseRules` ("Children allowed"); a new label there falls back to "No ..." and the general icon. | Accepted: the tests check every word on the page. |

Open question (second review): with the rule on, the page still shows "Suitable for children", "Suitable for infants" and "Cooking allowed" as it did before; the request form does not list them. They are not restrictions, so they stay until decided otherwise.

Checks: each kind of rule `parseHouseRules` knows, and cooking, with `true`, `false`, `"true"` and `"false"` on the rendered page; the page against the request form of #4064 over 10222 lists of one or two rules, with the same restrictions in the same order and never a permission next to the restriction that forbids it; 12 of 12 guards broken on purpose turned a test red. Web `npm test`: 339 suites and 5008 tests green, 6 suites skipped as on acceptance.

## Not in scope

- The "Arrival and policies" trust card of the Elite home page and the Trust Signals template still reads `buildPolicyHighlights`, so `PetsAllowed: "true"` says "No pets" there; that copy is shared and the host can edit it.
- The domits.com listing page (`ListingDetails.js`, `listingdetails/views/propertyContainer.js`) and the host reservation details (`HostReservationDetails.js`) show a `"true"` or `"false"` text as "Pets allowed: false" instead of a restriction.
- The custom house rules of a listing (`customRules` in the snapshot) are not shown on the page or on the request form.
- `PropertyHandler` `updateHouseRules` writes `PartiesEventsAllowed` and `QuietHoursStart`, names `parseHouseRules` does not know; no web client calls it.
- A new rule in `POLICY_RULE_CONFIG` with `invert` that `parseHouseRules` does not read would show its "No ..." label when on; the three such rules today are all read by it.
- `policies.all`, `featured` and `summary` are no longer read by any page; they stay in the shared model.
