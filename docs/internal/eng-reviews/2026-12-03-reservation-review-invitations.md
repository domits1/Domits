# Automated reservation experience review invitations

Pull request: not opened
Issue: not supplied
Reviewed commit: 043a84172 plus the current uncommitted reservation-review changes
Result: 1 blocking finding, fixed after user approval of option A; no remaining blocking findings.
Skill: `.claude/skills/eng-review/SKILL.md`
Scope: architecture, code quality, tests and performance of this chat's implementation.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (9/10) | backend/functions/ReviewSystem/business/service/reviewService.js:211-220 | Reservation processing could exhaust the shared Lambda budget before post-checkout processing began. | Fixed in the working diff: user approved A; reservation-only context reserves half the observed runtime for checkout work. Both safety margins remain. Mixed-backlog regression passes. |

### Verified evidence (original implementation before the fix)

- `backend/functions/ReviewSystem/business/service/reviewService.js:212-213`: `await new ReservationReviewService({ repository: this.repository,` / `notifier: this.notifier ?? new ReviewRequestNotifier(), now: this.now }).process(context);`
- The existing flow starts afterward at `reviewService.js:217`: `const bookings = await this.repository.findReviewRequestCandidates(this.now());`.
- `backend/functions/ReviewSystem/business/service/reservationReviewService.js:34-35`: `for (const request of await this.repository.findDueReservationReviews(this.now())) {` / `if (context?.getRemainingTimeInMillis?.() < 30000) return;`.
- `reviewService.js:243-246`: `const remainingTimeMs = context?.getRemainingTimeInMillis?.();` then `if (remainingTimeMs < 30000) {` and `return { bookingId: candidate.id, status: "TIME_BUDGET_EXHAUSTED" };`.
- `backend/infrastructure/review-requests/README.md:36`: `- ReviewSystem timeout: **120 seconds**.` This is owner-provided configuration, not a live check.

The first flow can return below 30 seconds; the second then refuses every claim.
This violates the requirement to preserve existing post-checkout invitations.
Options: reserve a bounded time slice for each flow (recommended); isolate invocations with additional orchestration; or explicitly accept starvation (not recommended).
Simply reversing the order transfers the starvation risk to reservation invitations.
Decision: user approved A. The reservation context now reports actual remaining time minus a reserved half, captured lazily on its first budget check. Checkout keeps the original context. This prevents reservation claims consuming the reserved time; it does not bound stalled database calls or guarantee batch throughput.

## What already exists

- Successful payment confirmation atomically writes BOOKING_PAID with a UTC millisecond occurredAt timestamp; the implementation reuses that event without changing its messaging status.
- Review_Request already provides persistent deadlines, unique booking/type/guest identity, claims, attempts and completion. No new storage or scheduler is introduced.
- EventBridge, Cognito guest lookup, EmailNotificationService and SES are reused. Unknown email outcomes follow existing manual reconciliation rather than an unsafe resend.
- The authenticated form/API enforce booking ownership. GUEST_TO_PLATFORM feedback bypasses checkout and remains SUBMITTED/UNPUBLISHED; property aggregates filter GUEST_TO_PROPERTY.

## Failure modes

| Path / production failure | Test coverage | Handling | User-visible result |
|---|---|---|---|
| Scheduling: repeated event or restart | Deadline preservation and duplicate insertion covered; SQL generation checked, not a live database concurrency test | Unique index plus insert-ignore | One invitation deadline |
| Delivery: early polling, cancelled/deleted booking, changed guest or existing review | Covered in reservationReview.test.js | Due-time claim plus fresh eligibility/identity/review checks | No invitation |
| Preparation: account lookup fails or email is absent | Shared notifier tests cover lookup failures; reservation retry tests cover safe errors | Bounded retries or terminal failure | No email; operational logs |
| Delivery: ambiguous provider outcome or process crash | Ambiguous failure covered; process-crash recovery not exercised | FAILED/SENDING requires reconciliation; no automatic ambiguous resend | No delivery guarantee; operator action needed |
| Submission: unauthenticated/wrong guest, invalid input or future checkout | Existing auth/validation plus platform ownership/form tests | API rejection; confirmed platform feedback permits future checkout | Login, clear error or success |
| Shared worker: reservation backlog consumes the time budget | Mixed-backlog test runs both real service paths with a decreasing clock; failed before fix, passes afterward | Reservation-only reduced budget reserves runtime for checkout claims | Both flows deliver in the regression; excess backlog waits for later runs |

## Diagrams

Component-level flow (current implementation):

```text
Confirmation transaction ▶ BOOKING_PAID outbox
                                  ▼
EventBridge ▶ ReviewSystem ▶ schedule platform requests ▶ send due platform requests
                                                               ▼
                                                process post-checkout requests (reserved runtime)
Email ▶ login ▶ ownership/status validation ▶ SUBMITTED platform feedback
```

Request states: `OPEN ▶ SENDING ▶ SENT`; safe failures return to OPEN until exhausted;
ineligible requests become CANCELLED, uncertain sends become FAILED, feedback completes the request.

## Not in scope / decisions

- Deployment and live AWS checks: review is local; schedule remains controlled by existing deployment configuration.
- Platform moderation/history UI: deferred; current property moderation/history deliberately excludes this new feedback lifecycle.
- Exactly-once provider delivery: SES integration has no idempotency key; accept existing reconciliation design, not an exactly-once claim.
- Performance: bounded batches still make sequential database/dependency calls. Production cardinality, query plans and full-batch timing are unverified; measure before adding indexes. No speculative latency finding is raised.
- New scheduler/storage: rejected in favor of existing infrastructure; reservation processing now reserves half its initially observed runtime for the existing flow, retaining safety margins and operational reconciliation.

## Validation and independent review

- Reran reservationReview, automatedReviewRequests, reviewRequestNotifier and reviewSchedule after the fix: 4 suites, 142 tests passed. The mixed-flow regression was observed failing before the fix, then passing afterward.
- Independent reviewer confirmed the original P2 finding, reviewed the fairness fix and regression, and confirmed closure with no additional findings. Both reviewers retain the documented database-latency and batch-capacity limitations.
- Production code changed only after approval of A. The full diff, tests and this review record total 490 changed lines; git diff --check passes. No PR was opened or deployment performed.
