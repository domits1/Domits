# Stay experience review domain

Pull request: not opened
Issue: not supplied
Domain base: `3d2d6df2d`; retrieval follow-up base: `5dd9a98c7`.
Targets: domain/submission changes and current published retrieval diff.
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

## Published experience retrieval follow-up

### Architecture and API

The experience is the individual booked stay, identified by Booking.id. Reuse
`GET /reviews?scope=experience-public&bookingId=<booking-id>&limit=20&offset=0`.
No new API Gateway resource is needed. Limit is 1-100; offset is 0-100000.
Only these query fields are accepted; repeated parameters are rejected.
The public result includes booking_id, overall_score, review_count, category_ratings,
reviews and next_offset. Empty results have zero count, null averages and no next page.

Decision: exact booking identity, rather than broad property/provider aggregation,
keeps different stay experiences separate. Under existing uniqueness there is normally
at most one guest experience review per booking. No activity identifier is invented.
The same public data is available to providers and guests. Private feedback remains
at the authenticated `/reviews/{id}/private-feedback` endpoint, restricted to its
recorded provider/author. Internal Domits feedback is not included in the public feed.

```text
Existing GET /reviews (experience-public scope + bookingId)
                         ▼
Shared published-subject query + exact booking/type + verification + eligible stay
                         ▼
Overall average/count + active category averages + recent page + page ratings
                         ▼
Explicit public projection; private feedback uses separate existing authorization
```

### Code quality and reuse

Extract the existing host aggregation body into getPublishedSubjectPage, keeping host
and experience wrappers. Rename category query parameters to subject-neutral names.
The host predicates/output remain unchanged. Property aggregation continues to use
GUEST_TO_PROPERTY; host aggregation continues to use GUEST_TO_HOST.

### Tests and failure modes

| Failure/boundary | Handling and visible outcome | Coverage |
|---|---|---|
| Wrong experience identity or type | Exact booking/type predicates on every query | Generated SQL assertions |
| Rejected/restricted/deleted/unpublished review | Both status and publication_status must be PUBLISHED | Generated SQL assertions |
| Missing/mismatched/ineligible participation | Matching booking guest/host/property, paid/confirmed and completed stay required | Generated SQL assertions |
| Invalid/repeated query or unbounded pagination | Clear 400 before database call | Controller tests |
| Another provider requests private feedback | Existing authorization returns 403; anonymous returns 401 | Controller tests |
| Private/internal fields present on stored entity | Explicit SQL selection and public output projection exclude them | SQL/output tests |
| Empty subject | Empty page, null averages, zero count; skip page ratings query | Repository tests |
| Database failure | Existing controller maps dependency errors to generic 500 | Existing controller coverage |

Tests check AVG/COUNT construction, configuration-scoped category ratings, descending
timestamp/ID ordering, pagination lookahead and unchanged host behavior. Database
results are mocked; no live filtering or concurrency test is claimed.

### Performance and engineering review

Three bounded query operations for an empty result and four for a populated page;
no per-review queries. Aggregates are unpaginated; page size is bounded. Existing
booking/type uniqueness index supports subject selection. Separate queries can observe
concurrent publication changes, matching the existing host consistency model.
Independent engineering review found no blocking findings across all four passes;
no disagreements. The independent reviewer inspected tests without running them.
Validation: `npm test -- --runInBand test/ReviewSystem` passed all 43 suites and
1,090 tests. Existing error-path/alert credential logs were emitted; command exited 0.
`git diff --check` passed. No live database test or deployment was performed.

## Guest experience form follow-up

Target: current frontend diff on feat/experience-review-form-ui.
The user-confirmed experience remains a booked stay. The supplied screenshot is the
layout reference; its sample activity details are not production data. Its three host
categories and 1,000-character counter conflict with the established experience API.
Decision: preserve the configured four experience categories and 500-character limit,
while reusing its navy typography, gold stars, green submit action and two-column cards.

Architecture: existing authenticated getGuestBookings supplies owned completed stays
and canonical booking IDs. The history CTA opens a selector; a selected booking opens
the shared review form with GUEST_TO_EXPERIENCE. No payment-ID fallback is used.
Selected-booking listing enrichment reuses the existing summary source; unavailable
metadata is omitted or shown as a generic completed stay, never fabricated.

```text
Guest review history ▶ eligible completed stay selection ▶ shared experience form
                                                          ▼
Authenticated createReview ▶ saved draft ▶ publishReview ▶ moderation pending
                                                          ▼
Existing written history + Experience Review label
```

Code quality: reuse existing radio ratings, validation, API utility, submission lock,
publication retry, history cards and reservation layout styles. Experience ratings use
experience_quality, service, communication and value; switching types clears inputs.
The existing edit route preserves experience type through navigation state where the
edit response omits it. No backend/database changes are included.

| Failure | Handling and visible result | Coverage |
|---|---|---|
| Booking source unavailable / unauthorized or incomplete stay | Existing eligibility error; no submission | Shared form tests |
| No eligible stays | Explicit empty state with no fabricated metadata | Added selector test |
| Missing rating/title/text/category | Field validation; no API call | Added experience cases |
| Submission API error | Announced error, retain feedback for retry | Added experience case |
| Duplicate review / concurrent click | 409 disables type; in-flight ref prevents duplicate request | Added experience cases |
| Publication failure after save | Retry saved draft without another create | Existing shared lifecycle tests |
| Experience appears in history | Type label and moderation-pending text | Added history case |

Performance: one booking-list request for selection, with no per-row property fetches.
Existing cleanup guards discard stale booking responses after navigation/auth changes.
Responsive CSS stacks cards at 680px; narrow controls wrap. Native radio groups, labels,
focus behavior, disabled states and live error/status messages are reused.

Engineering review: independent reviewer found no blocking issues in architecture,
code quality, tests, performance or accessibility; no disagreements. A previously
reviewed stay may remain selectable; the backend duplicate guard and UI lock remain
authoritative. The content/layout test is not a screenshot comparison.
Visual QA found and fixed a hidden-legend width issue: the existing
`ReviewPage.module.css:196-199` rule `.category legend { float: left; width: 100%; }`
overrode srOnly sizing. Experience-specific legend width/float rules prevent overflow.
The experience type selector uses a native disclosure in the header to preserve the
screenshot's card alignment. Keyboard/native radio behavior is retained.
Validation: ReviewPage and GuestReviewNavigation passed 111 tests across two suites.
An additional temporary render test passed and was removed after producing previews.
Actual React output with test booking fixtures was rendered in headless Chrome at
832px and 390px CSS viewport widths; desktop/mobile screenshots were inspected and
horizontal overflow measurements passed. These are fixture renders, not a live-account
end-to-end test. Final independent review found no new blocking defects.
`git diff --check` passed. No backend/database or dependency changes.

## Not in scope

- Separately purchased activities: excluded by the confirmed stay-experience meaning.
- Invitation scheduling and dedicated experience history endpoints: existing written
  history supports the frontend labels added above; backend history defaults remain intact.
- Applying migrations, deployment, opening a PR or committing: not performed here.
