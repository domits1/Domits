# Guest review submission and publication

Pull request: not identified locally
Issue: not identified locally
Reviewed commit: b425fd567
Comparison: origin/acceptance (c5a7219af)...HEAD
Result: 2 P2 findings, both fixed following user decisions A; changes uncommitted. No remaining blocking findings.

## Findings

Evidence and line numbers refer to b425fd567. Decisions describe subsequent working-tree fixes.

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (10/10) | backend/functions/ReviewSystem/business/service/reviewService.js:574 | Concurrent publication returns a false 403 to a non-author approver. | Fixed: published recovery checks author or current approver authorization; active/revoked-role regression cases added. |
| P2 (10/10) | backend/functions/ReviewSystem/data/publicReviewRepository.js:46; backend/functions/ReviewSystem/data/hostReviewRepository.js:208 | Public ratings and host analytics count different populations. | Fixed: persisted VERIFIED_STAY determines eligibility consistently; shared public/host query regression added. |

### 1. Publication recovery authorization

At reviewService.js:561, `if (current.status === "APPROVED") {` restricts the approver check to APPROVED; line 565 otherwise returns `this.canPublishReview({ userId, review: current });`. The default at line 117 is `review.reviewer_user_id === userId`.
Recovery at line 574 executes `if (!(await authorize(current))) throw new ForbiddenException("You cannot publish this review.");` before line 575 accepts `isPublished(current)`.
The ordinary published path at lines 549-553 explicitly permits `await this.assertReviewApprover(userId, username);`.

If two approver requests read APPROVED and one publishes first, the other reloads PUBLISHED and fails the author-only fallback despite its approver role. The fix applies the ordinary published authorization during recovery, without an extra write. Tests cover success, revoked role, one attempted write, and absence of private feedback. Original guest conflict tests remain.

### 2. Rating population divergence

Public evidence at publicReviewRepository.js:46: `const eligible = () => applyCompletedStayConditions(eligibleReviewQuery(database, propertyId)`; line 49 joins Booking with `stay.id = review.booking_id AND stay.guestid = review.reviewer_user_id AND stay.property_id = review.property_id`.
The helper at util/verifiedStay.js:14-15 requires `LOWER(TRIM(stay.status)) IN (:...stayStatuses)` and `stay.departuredate > 0 AND stay.departuredate <= :stayNow`.
Host score at hostReviewRepository.js:211-220 filters publication, type, rating and owned Property, then selects `AVG(review.overall_rating)` and `COUNT(*)`, with no booking or verification predicate. The diff removes verification predicates from other host aggregates too.

An active property with one published 5-star review whose booking is later cancelled therefore has public count 0 / score null but host count 1 / score 5. Missing or reassigned bookings also diverge. Both requests succeed silently.

### Eligibility decision (ADR)

Context: live public booking checks disagreed with host historical aggregates.
Options: persisted verification; live booking eligibility everywhere; explicitly different rating populations.
Choice: user selected persisted verification. Public score/count/page and host score/performance/history/trends/categories now require VERIFIED_STAY. Host response eligibility retains its existing VERIFIED or VERIFIED_STAY policy.
Consequences: later booking cancellation, refund, deletion or reassignment does not erase historical ratings. Legacy unverified reviews remain excluded until verified by the existing persist_verified_stays migration. Publication/moderation checks and active-property/host authorization remain in force. No live data or migration execution was performed.

## What already exists

- Versioned publishDraft transactions, ReviewRules and approver-role checks are reused.
- Existing persisted verification and migration infrastructure already on acceptance is reused; no new schema or state added.
- Public review components moved into components/ retain existing filter, pagination, badge and error handling. Production and test imports point to the moved modules.

## Four passes

- Architecture: verified public/host eligibility inconsistency; fixed with the approved historical policy.
- Code quality: state-sensitive authorization reused in the wrong recovery state; fixed with published-state authorization.
- Tests: original guest conflict tests existed; added active/revoked approver cases and shared public/host generated-SQL invariants. Separate analytics tests assert persisted eligibility.
- Performance: removing current Booking joins eliminates three repeated joins per public request. Page size remains bounded, with batched category/response reads. No production query-plan or latency claim.

## Failure modes

| Path | Realistic failure | Test coverage | Handling / user visibility |
|---|---|---|---|
| Publication recovery | Another request publishes first | Guest and active/revoked approver cases | Returns safe published view when authorized; revoked role gets 403. |
| Publication recovery | Draft/author changes or review is deleted/rejected | Existing conflict/ownership/removal cases | 409/403/404 preserved and surfaced to caller. |
| Rating eligibility | Booking is cancelled, reassigned or removed | Actual TypeORM SQL for public score/count/page and host score asserts VERIFIED_STAY and no Booking read/join | Historical rating remains stable; test uses mocked results, not live database fixtures. |
| Legacy review | Stored verification not yet migrated | Existing persistVerifiedStaysMigration suite | Excluded until verified; existing migration is the rollout dependency. |
| Public read | Database timeout | Existing controller error-path coverage | Error propagates; frontend exposes error and Retry. |
| Component move | Stale import | Source search and preceding frontend review suites | Module resolution fails visibly; no stale production reference found. |

No established failure lacks tests, handling, and a visible symptom simultaneously; no additional critical gap claimed.

## Diagrams

Component/data flow after fixes:

```text
Guest / approver request
  ▼
Authorize current state
  ▼
publishDraft transaction + version check
  ├─ success ▶ safe review view
  └─ 409 ▶ reload ▶ published author/approver check or pending-state check

Published reviews
  ▼
Persisted VERIFIED_STAY + publication/type/rating filters
  ├─ public ▶ active property ▶ score/count/page
  └─ host   ▶ owned property ▶ score/trends/categories
```

State flow: `DRAFT ▶ PENDING_APPROVAL ▶ APPROVED ▶ PUBLISHED`.
Recovery accepts a concurrent completed transition; it does not initiate another write.

## Independent second opinion

A separate reviewer independently confirmed both P2 findings. Both reviewers agreed on severity and confidence. Follow-up inspection confirmed both fixes with no new blocker or unresolved disagreement. The reviewer emphasized that eligibility coverage is generated SQL with mocked results, not a live database cancellation/reassignment fixture.

## Validation

- Prior merge validation on b425fd567: frontend review tests passed, 27 suites / 306 tests; backend review suites passed after reconciliation.
- Finding 1 follow-up: review.test.js and guestReviewPublication.test.js passed, 2 suites / 186 tests.
- Full backend ReviewSystem suite after both fixes: 29 suites / 629 tests passed. git diff --check passed.
- No live AWS/database execution, migration execution, production performance measurements or authenticated browser validation.

## Not in scope

- Unrelated acceptance changes: review compares this branch delta only.
- Live deployment and legacy data migration: existing operational workflow; no live data changes authorized here.
- Broad moderation redesign and route mocking cleanup: not necessary for these concrete fixes.
- Additional implementation without a decision: skill requires one issue at a time; user explicitly approved both fixes.

## Decisions

1. User chose A: fix published-state approver recovery and add regression coverage. Implemented.
2. User chose A: use persisted historical verification consistently. Implemented.

## Follow-up: DSQL retry feedback and branch currency

- Verified against AWS concurrency-control documentation: https://docs.aws.amazon.com/aurora-dsql/latest/userguide/working-with-concurrency-control.html. OC000 (data conflict) and OC001 (schema conflict) both carry SQLSTATE 40001. TypeORM retains the PostgreSQL driver error; the existing helper unwraps it and retries the entire transaction with bounded exponential backoff and jitter. No broader error matching is necessary for the documented driver path.
- Expanded transaction regressions to explicitly exercise both DSQL messages with wrapped SQLSTATE 40001 errors and to verify the three-attempt bound for each direct error shape. Unrelated SQLSTATE errors remain non-retryable.
- Merged acceptance at 54213c4e3 into this branch (merge aa14e5199), with no conflicts. At verification the branch has zero commits missing from acceptance. Its three-dot diff remains limited to review changes and their documentation/tests; unrelated acceptance changes do not become PR changes.
- Focused validation: reviewEntities.test.js and guestReviewPublication.test.js passed, 2 suites / 70 tests. git diff --check passed. No live DSQL execution performed.
