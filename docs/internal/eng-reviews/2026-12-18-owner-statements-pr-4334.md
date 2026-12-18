# Engineering review — Owner Statements PR #4334

## Review findings and decisions

- Host scoping: the three statement routes derive the host ID from the authenticated token. Service/repository reads and writes keep that host ID in the query scope.
- Source validation: missing, duplicate, non-finalized, mismatched and malformed invoice inputs remain blockers; they are not converted to zero.
- Draft orchestration: added service-level tests for a normal draft, same-key replay, same key with a different period, and recovery after the second currency snapshot fails to save.
- Refund warnings: zero-valued database amounts such as `"0"` no longer produce an unconfirmed-refund warning. Positive amounts and refund metadata still do.
- Ownership periods: bookings without any stay night assigned to the requested owner are excluded before invoice validation. Nights with no ownership rows are skipped; nights with active ownership rows still require a complete 10000-basis-point split.
- API semantics: malformed statement IDs now return a 400 client error. Replayed draft requests return HTTP 200; newly created drafts return HTTP 201.
- Ordering: property IDs use the same deterministic comparator in the service and snapshot repository. Currency ordering remains locale-aware.
- Dead code/documentation: removed the unused exact-idempotency lookup and updated the policy document's out-of-scope statement to describe the implemented provisional draft generator.

## Remaining design risks

- A multi-currency request still persists one snapshot per currency rather than one atomic set. If a later currency fails, an earlier snapshot can already be visible; the retry path is covered by the service test and completes the missing currency without duplicating the earlier one. Atomic batch persistence remains a follow-up.
- The unique key is scoped to each currency suffix. A concurrent request using a different currency set can still require a request-level idempotency reservation to make the entire set atomic.
- Gross and refund amounts are allocated independently by the largest-remainder policy. Finance should approve the desired netting/rounding boundary before drafts are treated as financially final.
- Booking date-only inputs and the SiteMinder/Channex import paths normalize date strings to UTC midnight. The generic booking-date parser also accepts numeric timestamps without normalizing them; this path should be treated as an integration contract to verify before removing the builder's midnight validation.

## Validation

- New and existing focused Jest suites are included in this PR. CI results are pending for this commit.
