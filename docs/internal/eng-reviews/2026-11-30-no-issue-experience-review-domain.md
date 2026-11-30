# Stay experience review domain

Pull request: not opened
Issue: not supplied
Reviewed base: `3d2d6df2d`; target: current branch diff and category seed additions
Result: no blocking findings under the user-confirmed stay-experience meaning

## Scope and identity decision

The user explicitly confirmed that experience means the guest's overall experience of
an accommodation stay. It is another review type, alongside property and reservation.
The authoritative participation record is therefore the existing Booking, not a separately
purchased activity. This clarification supersedes the original separate-activity wording.

Context: Review already requires booking, property, host and reviewer identifiers.
Options considered: add activity/participation columns; reuse booking identity.
Decision: reuse booking identity under the confirmed meaning. No identity schema change
is necessary. Do not create experience IDs or a speculative participation service.
Consequence: this implementation supports stay experiences only; separately purchased
activities would require their own authoritative records and a schema extension.

## What already exists

- Review stores overall rating, title, written and private feedback, identity and states.
- Review_Rating stores category ratings. Review_Category scopes active keys by type.
- ReviewService derives guest/property/host identity from the authenticated booking.
- Booking eligibility requires paid/confirmed status and a completed stay.
- Existing uniqueness on `(booking_id, review_type, reviewer_user_id)` prevents both
  repeat submissions and concurrent duplicates while permitting different review types.
- The existing draft, approval, rejection, verification and publication flows are reused.
- Public property and host rating queries explicitly select their own review types.

## Architecture

Add GUEST_TO_EXPERIENCE to the shared guest type list used by submission, updates,
moderation and review repositories. Store no user reviewee for experience reviews, as
with reservation reviews; the subject is the stay identified by booking/property.
The existing endpoint accepts overall rating, written feedback and configured categories.

```text
Authenticated guest + booking_id + GUEST_TO_EXPERIENCE
                         ▼
Booking identity / ownership / completed-stay eligibility
                         ▼
Review + Review_Rating transaction + existing unique index
                         ▼
DRAFT ▶ PENDING_APPROVAL ▶ APPROVED ▶ PUBLISHED
                         ▼
Separate review type; property and host aggregates remain filtered
```

## Code quality

Use the existing shared validation and persistence rather than a parallel service.
Seed Experience Quality, Service, Communication and Value through Review_Category
in both test/main, preserving existing configuration, including inactive categories.
The migration follows the existing host seed convention; rollback preserves data.
No frontend changes or additional tables. Category migration must be applied to use
category ratings; reviews with overall rating and written feedback need no category seed.

## Tests and failure modes

| Failure or boundary | Handling and visible result | Coverage |
|---|---|---|
| Missing booking | Reject without writes; 404 | Service and HTTP parameterized tests |
| Wrong guest or self-review | Reject without writes; 403 | Service and HTTP tests |
| Cancelled, future or invalid checkout | Reject without writes; 400 | Service and HTTP tests |
| Spoofed identity/state fields | Derive identity from caller/booking and force draft states | Service and HTTP tests |
| Duplicate booking/type/reviewer | Preflight conflict; database constraint maps concurrent duplicate to 409 | Service and HTTP tests |
| Another review type on same booking | Permit distinct types | Four-type coexistence tests |
| Invalid overall rating or written feedback | Existing validation; 400 | Service and HTTP tests |
| Unknown/inactive/wrong-type categories | Configuration validation; 400 | Service and HTTP tests |
| Booking changes before publication | Recheck booking; reject ineligible transition | Service lifecycle tests |
| Unauthorized approval/publication | Existing staff checks and lifecycle | Service lifecycle tests |
| Rating persistence | Existing transaction writes Review and Review_Rating | Repository tests include experience type |
| Category seed failure | Propagate database failure; rerun uses type/key existence guard | SQL-shape test; no live database execution |

Existing public query tests assert property/host type predicates. Category configuration
uses its own type even where communication/value keys overlap other types.
Database uniqueness is reused, not replaced by an application-only check. Unit tests
simulate the database conflict; no live race or migration integration test is claimed.

## Performance

No additional request queries: existing indexed booking and duplicate lookups, configured
category validation and transactional persistence. Migration performs eight bounded
insert-if-missing queries. Concurrent migration execution is not newly guaranteed.

## Findings and decisions

No findings. Independent review agrees with booking identity reuse, type isolation,
null reviewee and existing lifecycle/uniqueness reuse. No disagreements. The reviewer
inspected tests without running them; execution results are recorded separately below.

## Validation

`npm test -- --runInBand test/ReviewSystem`: 42 suites, 1,068 tests passed,
including the submission identity follow-up below.
The suite emitted error-path/alert credential logs but exited successfully.
Diff whitespace check passed. Backend-only change; fewer than 500 changed lines.
No migration was applied and no live database integration test was run.

## Submission identity follow-up

Reviewed base: `4d77f9045`; target: submission follow-up diff in this same PR.
The user reconfirmed that experience means the guest's booked stay. Booking remains
the authoritative participation, property and provider record.

Architecture decision: reject inconsistent backend booking identity before duplicate
lookup, category lookup or persistence, rather than relying on a later database error.
The returned booking ID must match the requested booking. Guest, host and property
identifiers must be nonempty canonical strings of at most 255 characters, matching
the review identity column limits. Invalid identity returns a clear 409 with support
guidance. No new tables or changes to transaction/lifecycle handling are required.

Code quality: one experience-specific guard uses the existing type constant and
ConflictException. No parallel submission service is introduced.

```text
Authenticated experience submission
                 ▼
Booking lookup ▶ identity consistency ▶ ownership / completed-stay eligibility
                 ▼
Existing validation / duplicate key / transactional review + ratings
                 ▼
Existing draft ▶ moderation ▶ publication lifecycle
```

| Failure | Handling / visible outcome | Coverage |
|---|---|---|
| Wrong booking ID or missing/noncanonical/oversized identity | 409; no duplicate lookup or writes | Added HTTP tests |
| Unpaid, refunded or failed booking | Existing 400 eligibility error; no writes | Added HTTP tests |
| Duplicate participation | Existing booking/type/reviewer key and database uniqueness | Explicit experience key assertion plus existing conflict tests |

Performance: constant-size validation on an already loaded record adds no queries.
Independent review found no issues across architecture, code quality, tests and
performance; no disagreements. The reviewer inspected tests without executing them.
The full ReviewSystem execution result above includes these additional cases.
Dedicated experience retrieval/history and frontend work remain outside submission scope.

## Not in scope

- Separately purchased activities: excluded by the confirmed stay-experience meaning.
- Frontend UI, invitation scheduling and dedicated experience browsing/history: backend
  type support follows the existing host submission scope; current history defaults stay intact.
- Applying migrations, deployment, opening a PR or committing: not performed here.
