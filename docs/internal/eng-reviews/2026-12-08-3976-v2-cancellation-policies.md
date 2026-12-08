# feat(properties): finish the 8 cancellation policies from PR #3118 (#3976)

Pull request: #
Issue: #3976
Reviewed commit: 6407bba15
Result: 4 blocking, all fixed

## Findings

The branch merges `feat/832-v2-cancellation-policies` (closed PR #3118) into a fresh branch from `acceptance`. The issue's open review points are fixed in their own commits: only the 8 policy ids are accepted (`util/constant/cancellationPolicies.js`, a 400 for anything else), the new policy is switched on before the old ones are switched off, `es.json` has the policy texts, and there are tests for `validateCancellationPolicyPayload` and `updateCancellationPolicy`.

The pre-flight on the real database (2026-12-08) showed that policies are stored two ways: older rows in `value`, rows saved by the host editor in `value_new` (the `rules` table types all 8 policies as `text`). That led to the first two findings.

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | General-Bookings-CRUD-Bookings-develop/data/propertyRepository.js:172 | The booking only recorded a policy saved in `value = true`, so a policy saved by the host editor in `value_new` was never found: 806 of 830 bookings have no policy, and their refund fails with "Unsupported cancellation policy" | Fixed in 7ea854563: reads `value = true` or `value_new = 'true'`, preferring `value_new` |
| P1 (9/10) | PropertyHandler/business/service/propertyService.js:1102 `getCancellationPolicy` | Returned the first policy row even when it was switched off; the old branch made the guest booking and reservation pages prefer this value, so a guest could see a different policy from the one the refund uses | Fixed in 96340a7fc: returns the policy that is switched on |
| P1 (9/10) | migration pre-flight (runbook block 4) | Failed on the real database: 1 `Limited` row, from the deleted test property `0c80b5e8-0030-468d-adcf-53cca9ee1ce8`. Six properties also had Flexible, Moderate, Firm and Strict all switched on | Fixed in 6407bba15: runbook blocks 1 to 3 delete the 8 leftover test rows and keep only Flexible on the six properties, approved by Stefan on 2026-12-08 |
| P1 (8/10) | 20261014_cancellation_policy_strict_to_limited.sql:89 | The last runbook check only counted `value = TRUE`, so it reported no problem for the six properties above | Fixed in 6407bba15: counts `value_new = 'true'` as well |
| P2 (9/10) | PropertyHandler/data/repository/propertyRuleRepository.js:179, 200 | Any `CancellationPolicy:*` name was accepted as a rule | Fixed in b175eea0e: only the 8 policy rules |
| P3 (9/10) | refund.test.js | The old branch's test expected the refund record from before `acceptance` changed it | Fixed in d2cbb4dec |

## Not in scope

- The 806 existing bookings without a policy stay empty (Stefan, 2026-12-08). New bookings get one from this change on.
- One property still stores Moderate only in `value`; the host editor shows no policy selected for it. Bookings read it correctly.
- `hostPropertyApi.js` still turns the selected rule into a policy id with its own string code.
- `booking.cancellation_policy` holds both `Moderate` and `moderate`; the refund calculator ignores case.
