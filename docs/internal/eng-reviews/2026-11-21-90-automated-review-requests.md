# Automated review requests

Pull request: #3646
Issue: #90
Reviewed commit: 09e06666b
Baseline: merged fix/guest-review-history-ui (bec620ffcb61df0c87ee98cc30d12db210073fff)
Status: historical review; see remaining-feedback review on 2026-12-02 below.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (10/10) | backend/functions/ReviewSystem/business/service/reviewRequestNotifier.js:32 at reviewed commit | Missing FRONTEND_URL sent invitations to localhost, despite deployment documentation promising a production default. Successful email acknowledgement then permanently marked the request SENT, with no automatic retry. | Fixed in working tree: owner selected https://domits.com default with explicit FRONTEND_URL override retained. Regression covers missing/empty configuration, acceptance and local overrides, and encoded booking IDs. |

Verified evidence at reviewed commit (before correction):

- `reviewRequestNotifier.js:32`: `const url = new URL("/review", process.env.FRONTEND_URL || "http://localhost:3000");`
- `backend/infrastructure/review-requests/README.md:5`: `Configure FRONTEND_URL on ReviewSystem for acceptance; it defaults to https://domits.com.`
- `backend/infrastructure/review-requests/template.yaml:13-14`: `ScheduleExpression: rate(15 minutes)` and `State: ENABLED`. The stack references an existing Lambda and does not configure its frontend URL.
- `reviewService.js:210-211`: `await this.notifier.send(booking);` then `status = "SENT";`.
- `reviewRepository.js:244`: candidate selection accepts only an absent request or an unsent, unclaimed OPEN request; SENT is not retried.

## Four passes

- Architecture: new EventBridge schedule reuses ReviewSystem, review_request,
  existing user-lookup/email Lambdas and publication completion. Atomic claims
  permit one attempt, not guaranteed delivery. The configuration/documentation
  disagreement is the finding above. No new public HTTP sending endpoint added.
- Code quality: fresh booking identity/status/checkout and existing-review checks
  precede delivery; lookup/email envelopes and numeric 2xx replies are validated.
  Uncertain outcomes retain claims and emit structured, content-free diagnostics.
  Delivery acknowledgement does not overwrite concurrent completion.
- Tests: mocked transport plus real TypeORM SQL construction cover claims,
  candidate cutoffs, competing workers, failure codes, acknowledgement errors,
  continuation and completion races. Tests check the link path but miss its
  default origin. Login-return/MFA behavior has dedicated tests.
- Performance: candidate batch is bounded to fifty bookings; enrichment/delivery
  proceeds sequentially, with two synchronous Lambda calls per actual send.
  No remaining-time budget or production latency/SQL-plan validation was run.
  Timeout leaves claims for manual reconciliation by design; actual deployed
  Lambda timeout/capacity must be checked before enabling the schedule.

## What already exists

Reuse completedStayError/applyCompletedStayConditions, unique request identity,
review submission ownership, existing email transport, authentication/MFA and
publication transactions. safeReviewDestination restricts login return navigation
to same-origin review paths with a booking/reservation/review ID. The login merge
preserves admin landing and review return behavior. No package change introduced.

## Failure modes

| Path / failure | Handling and visibility | Coverage |
|---|---|---|
| Missing frontend URL | Now defaults to production origin; explicit acceptance/local configuration still honored | Four origin regression cases added; P2 fixed |
| Missing/invalid rollout timestamp | Selection fails closed; scheduler receives error | Invalid config and cutoff tests |
| Cancelled/future/malformed/mismatched booking | Fresh check cancels claim; no email | Eligibility/identity tests |
| Existing review or competing worker | Existing-review exclusion or conditional claim prevents send | Service checks and mocked competing SQL writes |
| Missing email, dependency function/transport/non-2xx/invalid reply | FAILED, structured diagnostic, no automatic resend | Notifier/service failure tests |
| Claim or acknowledgement fails | Batch continues with RECONCILIATION_REQUIRED; retained claim prevents duplicate attempt | Failure/continuation tests |
| Publication during delivery | COMPLETED retained; sent timestamp may still be attached | Completion race test |
| Invocation times out/crashes | SENDING persists; operator must inspect reconciliation query and email logs | Documented; no real runtime/crash test |
| Guest must sign in or complete MFA | Safe review destination retained; unsafe destinations rejected | Review-return and MFA tests |

No additional critical gap with absent tests, handling and visible symptom was
identified. At-most-once attempts deliberately accept possible missed delivery.

## Data flow (component level)

```text
EventBridge (15 minutes) ▶ ReviewSystem scheduler
                              ▼
completed bookings + rollout/cutoff + no review/request sent
                              ▼
OPEN ▶ conditional claim ▶ SENDING ▶ fresh booking/review check
                                      ▼
                               GetUserInfo ▶ email Lambda
                                      ▼
                          SENT / FAILED / CANCELLED
                                      ▲
publication ▶ COMPLETED (claim retained; acknowledgement preserves completion)

email review link ▶ ReviewPage ▶ login/MFA ▶ safe review return
```

## Not in scope

- Automatic retries/reminders: deliberately excluded to prevent duplicate emails
  after uncertain delivery; operators reconcile before any authorized retry.
- Deployment, real emails, live database concurrency, capacity/timeout tuning:
  not performed; mocks do not establish production delivery or SQL performance.
- Inherited history/UI changes and their prior reviews: outside incremental diff.
- Local email test JSON artifacts: reviewed as test inputs/responses, not evidence
  of successful production delivery. They contain a personal recipient address;
  no credential is present and this review did not send email.

## Independent second opinion

Separate reviewer confirmed the URL-default P2 and claim/completion reasoning.
No disagreements or additional verified backend findings. Dependency Lambda
implementations are outside this repository; existing callers corroborate their
request/response envelopes, but deployed behavior was not exercised.

## Validation

- Backend `npm test -- --runInBand test/ReviewSystem`: 20 suites, 492 tests passed.
- Earlier conflict-resolution checks on the same application tree: login admin/MFA
  suites 23 passed, 4 skipped; review-return suite 12 passed. These were run before
  the merge commit, not repeated during this review.
- ReviewPage frontend regression: one suite, all 48 tests passed.
- After URL correction: automatedReviewRequests suite, all 35 tests passed,
  including four default/override URL cases. Full backend result above predates
  this one-line correction; only the affected suite was rerun afterward.
- `git diff --check`: passed before adding record. No infrastructure deployed.

## Checklist

- [x] Review completed; P2 fixed following explicit owner decision.
- [x] Findings and decisions recorded here; no remote PR edit made yet.

## Owner decision and correction

Owner selected: "Default to https://domits.com, retain explicit override".
The notifier default now matches the README. Missing or empty FRONTEND_URL uses
production; an explicit acceptance or local URL retains existing override
semantics. Requiring mandatory configuration or deferring the broken default was
considered and not selected. No claim/delivery/retry policy changed, infrastructure
deployed or real email sent. Changes remain uncommitted.


## Re-review on 2026-12-01

Reviewed commit: `87ee2cf33a29bc9552fd26106528b55bb6db04a4`.
Baseline: `origin/acceptance` (`a8d90246b`); owner selected current branch diff.
Result: one new P2, fixed in working tree following owner decision A. Previous sections are historical results.

### Findings

[P2] (confidence: 9/10) backend/functions/ReviewSystem/index.js:73-75:
Scheduled failures are returned as HTTP 500 payloads rather than rejected Lambda
invocations. Candidate-selection configuration/DB errors therefore do not trigger
Lambda function-error metrics or asynchronous function-error retry handling.
Console logging still exists.

Verified evidence:

- `index.js:37-40`: scheduled dispatch awaits
  `scheduledService.processReviewRequests()` inside the HTTP try/catch.
- `index.js:73-75`: `} catch (error) {`,
  `console.error("ReviewSystem handler failed:", error);`, and
  `return jsonResponse(500, "Internal Server Error");`.
- `reviewService.js:174`: `const bookings = await this.repository.findReviewRequestCandidates(this.now());`.
- `reviewRepository.js:29-30`: invalid configuration throws
  `new Error("REVIEW_REQUEST_START_AT must be a positive epoch timestamp.")`.
- AWS primary sources:
  https://docs.aws.amazon.com/lambda/latest/dg/invocation-async-error-handling.html
  and https://docs.aws.amazon.com/lambda/latest/api/API_Invoke.html.
  Application response payloads do not constitute function errors.

Recommended decision: propagate scheduled errors while preserving HTTP responses;
add a handler regression for batch-selection rejection. Alternative: accept
log-only detection and explicitly document monitoring outside Lambda Errors.
Owner selected A: propagate scheduled errors and add a regression. Scheduled
dispatch now executes outside the HTTP try/catch; candidate-selection rejection
propagates unchanged. Existing per-booking failure/claim handling remains intact.
Two handler regressions cover configuration and DB selection errors.

### Four passes / what already exists

- Architecture: reuse ReviewSystem, existing request table/unique index, notification
  Lambdas, publication transaction and login/MFA. IAM gates scheduler invocation;
  existing HTTP caller authorization remains. Shared HTTP error envelope causes P2.
- Code quality: claim, fresh eligibility/review lookup, delivery and acknowledgement
  remain separated. Retained claims prevent automatic duplicate attempts. Safe
  review return rejects other origins/paths. No other verified actionable defect.
- Tests: preceding merge validation on this exact application tree passed backend
  ReviewSystem: 21 suites, 500 tests. Scheduled happy path and invalid repository
  configuration are covered; handler-level scheduled rejection is not covered.
- Performance: 50 candidates and sequential dependency calls bound each batch;
  no remaining-time budget or live SQL-plan/capacity validation. Timeout/throughput
  remains a documented deployment limitation.

### Failure modes

| Path/failure | Handling and user/operator visibility | Coverage |
|---|---|---|
| Candidate config/DB failure | Log; HTTP 500 payload masks failed invocation: P2 | Config tests; handler failure regression missing |
| Competing claim or claim DB failure | Skip or reconciliation result/log | Automated request tests |
| Cancelled/mismatched booking or existing review | Cancelled claim; no email | Eligibility/review tests |
| Missing email, dependency transport/function/non-2xx failure | FAILED retained claim and log; guest receives no invitation | Notifier/service tests |
| Acknowledgement DB failure or concurrent publication | Reconciliation log; retained claim and completion | Acknowledgement/completion tests |
| Runtime timeout/crash | SENDING persists for manual reconciliation | Documented; live timeout not tested |
| Login/MFA required | Safe review destination preserved | Frontend review-return tests |

No new failure with absent handling, tests AND visible symptom was found; no
additional critical gap is claimed. Scheduler visibility remains P2.

### Component data flow

```text
EventBridge -> handler -> candidate selection -> atomic claim
                 | error                            |
                 v                                  v
          HTTP 500 payload                   fresh booking/review check
          (invocation succeeds: P2)                 |
                                                    v
                                            user lookup -> email
                                                    |
                                                    v
                                          SENT / FAILED / CANCELLED
publication -> COMPLETED (claim retained; acknowledgement preserves completion)
email link -> ReviewPage -> login / MFA -> safe review return
```

### Not in scope / decisions retained

- Automatic retry of uncertain delivery: manual reconciliation avoids duplicates;
  propagating batch-selection errors does not reset delivery claims.
- Deployment, real email sending, live SQL/concurrency/load checks: not performed.
- Production timeout/capacity/alarms: require deployment validation; not asserted.
- Local email JSON artifacts: test inputs/responses, no new delivery executed.
- Historical review-history UI changes: outside incremental branch scope.

### Independent second opinion

Separate read-only reviewer independently raised the same P2. Primary AWS docs
confirmed its runtime premise. No disagreements or other verified findings.

### Re-review validation

- Frontend ReviewPage and LoginReviewReturn: 2 suites, 66 tests passed.
- Backend ReviewSystem on reviewed commit during preceding merge: 21 suites,
  500 tests passed; not redundantly rerun during this documentation-only review.
- Review record whitespace check passed. No application edits, deployment or email.


### Owner-approved P2 correction

- Scheduled dispatch moved outside the HTTP response catch in `index.js`.
- Handler regressions exercise real batch processing with rejected repository
  selection for configuration and database failures. HTTP error-envelope tests
  remain part of the validation command.
- At-most-once email attempts remain enforced by retained atomic claims. Invocation
  retries do not reset FAILED/SENDING/SENT records or resend their emails.
- Changes remain uncommitted; no infrastructure deployment or real email sending.

Validation after correction: `npm --prefix backend test -- --runInBand
--runTestsByPath test/ReviewSystem/automatedReviewRequests.test.js
test/ReviewSystem/handler.test.js --silent`: 2 suites, 53 tests passed.
`git diff --check` passed. No remaining blocking finding from this review.


## Feedback corrections on 2026-12-02

Status: superseded by remaining-feedback review below; this section records the earlier correction.
Earlier review results and working-tree status statements above are historical.

- Candidate SQL and fresh booking validation now require an account UUID guest ID,
  excluding OTA prefixes and dbw- site guests before lookup/delivery.
- Failures during booking/review checks or notification preparation release unsent
  SENDING claims to OPEN. Conditional updates retain concurrent COMPLETED records.
  Email invocation failures remain FAILED because delivery may have occurred.
- Scheduled dispatch goes through Controller and propagates invocation failures.
- Lambda context budgets stop new claims below 30 seconds and delivery below 25
  seconds. Dependency invokes have 10-second abort signals. Sequential processing
  is intentional to limit send throughput and isolate each booking's failure.
- Infrastructure defines Errors and reconciliation alarms with an SNS action.
  The schedule defaults to DISABLED until the deployment checklist is complete.
- Deployment checklist covers configuration, both schemas' indexes/columns, timeout,
  code before schedule, monitoring, and squash merge.

At this earlier review, deployed timeout and indexes were unverified because AWS CLI returned NoCredentials. Owner-supplied verification is recorded below.
No infrastructure deployed, real email sent, or uncertain delivery claim reset.

Validation after corrections: backend ReviewSystem passed all 21 suites / 515 tests.
Regressions cover non-account guests, retryable preparation errors, uncertain sends,
budget exhaustion, conditional release/completion races, abort signals and context
forwarding. CloudFormation YAML parsed with intrinsic tags; git diff --check passed.


## Remaining-feedback engineering review on 2026-12-02

Scope: current branch diff on feat/automated-review-requests, PR #3646, against
4cb54289e. Applied .claude/skills/eng-review/SKILL.md. The owner explicitly
requested these fixes and their retry policy; no additional scope approval needed.
Current status: listed findings corrected. Deployment configuration supplied by
the owner is recorded; full-batch execution capacity remains unvalidated.

### Verified findings and corrections

- [P2] (confidence: 10/10) backend/functions/ReviewSystem/data/reviewRepository.js:278
  at 4cb54289e: `{ status: "OPEN", claimedAt: null, sendCount: 0, updatedAt: now }`
  erased attempts, while line 266 set `sendCount: 1` for every claim. Combined with
  oldest-first LIMIT 50 this permitted repeated failing bookings to starve later
  guests. Fixed: preserve counts on release; atomically increment COALESCE count,
  compare the previously read count to prevent stale claimants, and enforce count
  less than three in both candidate SQL and claim UPDATE. Third retryable failure
  becomes FAILED. Nullable legacy counters count as zero. SQL predicates run before
  batching; no new schema or database state added.
- [P2] (confidence: 10/10) backend/functions/ReviewSystem/business/service/reviewRequestNotifier.js:35
  at 4cb54289e: `if (error.dependency !== "EmailNotificationService") error.safeToRetry = true;`
  included missing email and confirmed absent users. Fixed: explicit terminal
  missing-email / empty-account / UserNotFoundException handling; unconfirmed 404s,
  malformed replies, lookup throttling and transport failures remain retryable
  preparation errors. Email invocation sits outside preparation catch: uncertain
  delivery errors never acquire safeToRetry. Logs distinguish terminal preparation
  failures from requiresReconciliation delivery/acknowledgement errors.
- [P2] (confidence: 10/10) backend/functions/ReviewSystem/business/service/reviewService.js:177
  at 4cb54289e: `if (context?.getRemainingTimeInMillis?.() < 30000) break;`
  silently stopped the batch. Fixed: one pre-claim guard logs a structured warning
  with remainingTimeMs, processedCount, unprocessedCandidateCount and no guest data.
  The batch excludes the unclaimed candidate from results. The independent reviewer
  found an intermediate second-guard race returning SKIPPED silently; the final
  unified guard removes that race. Direct calls receive the same guard.
- [P2] (confidence: 10/10) backend/functions/ReviewSystem/business/service/reviewRequestNotifier.js:1
  at 4cb54289e: `import { LambdaClient, InvokeCommand } from "@aws-sdk/client-lambda";`
  crossed the business/data boundary. Fixed: data/reviewNotificationRepository.js
  owns invocation, aborts, envelope parsing and safe structured errors. The injected
  business notifier owns URL/email composition and retry eligibility.
- [P2] (confidence: 10/10) backend/infrastructure/review-requests was absent in
  4cb54289e (`git ls-tree HEAD backend/infrastructure/review-requests/` returned no
  files). Restored README and template with fifteen-minute scheduling disabled by
  default, source-rule/account Lambda permission, two exact dependency ARNs, SNS
  alarms for reconciliation, Lambda Errors and EventBridge FailedInvocations.
  The deployment checklist covers environment isolation and controlled activation.

### Four passes

- Architecture: controller dispatch is retained. Service coordinates candidate and
  claim repository plus injected notifier; only the notification repository imports
  AWS Lambda SDK. No HTTP sending route, schema migration or new external service.
- Code quality: nullable counters, stale reads, conditional claims, preparation vs
  delivery failures and concurrent COMPLETED transitions are handled explicitly.
  Existing FAILED/SENDING requests are not reset. No unnecessary code comments added.
- Tests: regressions cover release/count preservation, atomic increments, maximum
  enforcement in SQL and service, terminal/transient lookup, fifty failing old
  bookings yielding to the next booking, budget warnings, and direct-call guard.
  Transport, envelope, completion and acknowledgement regressions remain covered.
- Performance: candidates stay bounded to 50. Retryable poisoning consumes at most
  three processing attempts per request before exclusion. Sequential dependency
  calls remain deliberate; configured timeout/memory do not prove full-batch capacity.

### What already exists / decisions

Reuse review_request.send_count and nullable claim/timestamp columns, existing
unique identity, insert-or-ignore, conditional state transitions, publication
completion, controller dispatch and existing notification Lambdas. Keep the
approved production URL fallback while requiring explicit environment URL setup.

Decision: cap processing attempts at three instead of resetting counts or adding
an unbounded retry queue. Consequence: temporary preparation failure on the third
attempt stops automatic processing. Delivery uncertainty always stops automatic
processing, even on attempt one. Existing uncertain claims require reconciliation.

### Failure modes

| Path | Handling and visibility | Validation |
|---|---|---|
| Temporary lookup / malformed reply | OPEN with preserved count, then FAILED at three; structured preparation code | Notifier/service and counter/SQL tests |
| Missing email / confirmed absent account | Terminal FAILED; no email call, requiresReconciliation false | Missing/blank email, empty users and structured Cognito error tests |
| Fifty permanently failing old bookings | Excluded after terminal failure or third attempt; later booking advances | Four-run in-memory policy regression plus real TypeORM candidate SQL assertions; no live capacity claim |
| Two claimants / stale attempt snapshot | Atomic status/count predicates permit one increment/winner | Existing competing claim test plus atomic/count-limit SQL tests |
| Email transport/function/bad acknowledgement | FAILED retained claim; requiresReconciliation true; never automatically release | Data-layer error and uncertain-send tests |
| Database acknowledgement fails after send | Retained claim, batch reconciliation diagnostic, no release | Successful-send acknowledgement failure test |
| Publication races release/failure/ack | Conditional status changes retain COMPLETED | Release, FAILED and SENT completion tests |
| Budget below thirty seconds | Warning includes exact progress counts; no new claim | Batch warning and direct-call guard tests |
| Crash / slow database operation | May retain SENDING; operator reconciles; alarms for function errors | Documented operational limitation; live crash/latency test deferred |

No critical gap with absent handling, tests and visible symptom remains in the
changed paths. Runtime capacity and real dependency behavior remain deployment checks.

### Data flow (component level)

```text
EventBridge (disabled) -> controller -> service -> candidate/claim repository
                                          |
                                          v
                              business notifier -> data notification repository
                                                           |
                                                           v
                                                   user/email Lambdas

OPEN -> SENDING (+1 processing attempt)
          temporary preparation error -> OPEN, or FAILED at attempt three
          missing account/email       -> FAILED (terminal)
          uncertain email             -> FAILED (manual reconciliation)
          acknowledgement             -> SENT
publication                           -> COMPLETED (never reopened)
remaining time < 30s                  -> warning + stop before claim
```

### Deployment evidence and limits

Owner-supplied verified deployment record: timeout **120 seconds**, memory **256 MB**,
required request columns and unique (booking_id, review_type, guest_id) indexes
present in **both main and test**. These results supersede the earlier unknown
configuration status. No new live inspection is claimed by this change.
Timeout must exceed the thirty-second safety threshold. **Full-batch execution
capacity has not been validated**. The restored checklist keeps that validation
pending before controlled schedule activation.

### Independent second opinion

A separate read-only reviewer agreed with the retry/data-boundary design and
identified the intermediate duplicate-budget-guard observability issue. Fixed by
unifying the guard and excluding unclaimed candidates from processed results.
The reviewer rechecked the final implementation: no additional verified bugs.
No design disagreement on bounded retry, uncertain-send protection or completion.

### Not in scope

- Infrastructure deployment and scheduler activation: expressly excluded by owner.
- Real email sending and full-batch live capacity testing: excluded here; isolated
  capacity validation remains a deployment prerequisite.
- Database schema changes: existing columns/indexes meet the verified requirements.
- Retrying historical uncertain FAILED/SENDING deliveries: requires manual reconciliation.
- Unrelated guest review UI/authentication or PR/branch replacement: no changes needed.

### Validation and checklist

- Backend `npm --prefix backend test -- --runInBand test/ReviewSystem --silent`:
  **22 suites, 544 tests passed** on the final application/test tree.
- Infrastructure tests parse actual CloudFormation YAML including intrinsic tags,
  verifying disabled fifteen-minute schedule, exact invocation scopes and alarms.
- `git diff --check`: passed. Dependencies/SQL execution are mocked; these results
  do not establish deployed runtime capacity or actual email delivery.
- [x] Engineering review skill applied; findings fixed or explained.
- [x] Findings, independent review, deployment evidence and limits recorded here.
- [ ] Full-batch runtime capacity validation (operational prerequisite, not performed).


## Final reviewer feedback on 2026-12-02

Scope: requested FRONTEND_URL follow-up on feat/automated-review-requests, PR #3646,
against 627fdaaa7. Applied .claude/skills/eng-review/SKILL.md before the PR description
update; owner explicitly authorized the fixes. Earlier sections are historical.

### Verified finding and correction

[P2] (confidence: 10/10) backend/functions/ReviewSystem/business/service/reviewRequestNotifier.js:11
at 627fdaaa7: `url = new URL("/review", process.env.FRONTEND_URL || "https://domits.com");`
ran after the request was claimed. A configured relative value such as domits.com
therefore failed as a per-booking preparation error, consuming retry attempts instead
of failing the invocation. The same baseline reviewService.js selected candidates
at the beginning of processReviewRequests without frontend configuration validation.

Fixed: reviewService.reviewRequestFrontendUrl validates an absolute HTTP/HTTPS URL
once at batch entry, before candidate selection or any claim. Missing/empty values
retain https://domits.com. The configuration-only error propagates through the
existing scheduled controller/handler path, allowing Lambda Errors monitoring.
The validated URL is passed through processing to the notifier; each invitation
constructs a fresh /review URL, preserving separate booking IDs. Standalone request
processing also validates before claiming. No accepted retry, completion, attempt
count or dependency invocation behavior changed.

### Four passes / what already exists

- Architecture: reuse existing controller/handler rejection, notifier injection and
  URL construction. Validation belongs to the batch service before persistence.
- Code quality: accept absolute HTTP/HTTPS only, retain production fallback and
  acceptance override, avoid configuration content in error messages and avoid
  mutable environment dependence after the batch begins.
- Tests: invalid domits.com, relative/protocol-relative values, FTP/JavaScript,
  malformed HTTPS and missing authority fail before selection/claim/send. Valid
  production/acceptance/local URLs and empty/missing fallback keep correct links.
  Tests mutate configuration after validation to prove reuse, verify one validation
  per batch, verify handler rejection, and restore both relevant environment vars.
- Performance: one URL validation per batch adds negligible work; candidate bound,
  time budgets, atomic claims and concurrent completion remain unchanged.

### Failure modes

| Path | Handling and visibility | Coverage |
|---|---|---|
| Invalid configured URL | Invocation rejects before selecting/claiming; Lambda Errors can alarm; no attempts consumed | Invalid-value and scheduled-handler tests |
| Missing/empty configuration | Production fallback; explicit acceptance URL still honored | Batch-origin and notifier-origin tests |
| Configuration changes after validation | Validated URL reused for both bookings; no shared query mutation | Two-booking environment-mutation regression |
| Delivery/acknowledgement uncertainty or publication race | Existing retained claims and completion protections unchanged | Existing full ReviewSystem suite |

No critical gap with absent handling, tests and visible symptom found.

```text
configuration -> validate once -> select -> claim -> notifier(validated URL)
                       |
                       v
                invocation error (before attempts)
```

### PR description and merge checks

GitHub head 627fdaaa7: **1,470 additions + 12 deletions = 1,482 changed lines**.
Classification by changed-file path: **574 test lines**, **525 documentation lines**
and **383 implementation/infrastructure lines**. Documentation includes .md files;
tests include backend/test, frontend tests and .test files. The requested older
510-test-line estimate was corrected using these measured counts. Local follow-up
changes are excluded from this remote snapshot and remain to be committed/pushed.
The size checklist must classify the overall PR as over 1,000 lines while explaining
that implementation remains under 1,000.

The remote final changed-file list contains neither review-email-test.json nor
review-email-response.json. Removed artifacts may remain in branch history;
**squash merge only after required approvals**, never normal/rebase merge. GitHub
reports REVIEW_REQUIRED; no merge/auto-merge was performed or enabled.

### Independent review / validation / scope

A separate read-only reviewer found no verified actionable issues in this final
diff. No disagreement. Backend `npm --prefix backend test -- --runInBand
test/ReviewSystem --silent`: **22 suites, 557 tests passed**. `git diff --check`
passed. Dependencies remain mocked; no deployed capacity or real email delivery
claim is made. Full-batch capacity validation remains pending.

Deployment, infrastructure activation, real emails, schema changes, unrelated
refactoring and merging before approval are outside scope and were not performed.

- [x] Engineering review skill applied before PR description update.
- [x] Findings, corrections, independent review and verification recorded here.


### Quoted FRONTEND_URL follow-up on 2026-12-02

Confirmed Node URL parsing accepts a literal quote in the hostname of
`https://domits.com"/`; url.origin also retains that quote, so comparing origin
with the configured value minus its trailing slash would not reject the defect.
The batch validator now explicitly rejects literal single and double quotes.
This happens before selection/claiming, consumes no attempts and sends no email.
Valid uppercase hosts, trailing slashes and explicit default HTTPS ports remain
accepted; production/acceptance origins and missing/empty fallback are unchanged.

Regression cases cover quotes in the hostname, a fully quoted value and a quote
in the path; each asserts no selection, claim, finalization or notification.
Validation: automatedReviewRequests and handler tests, **2 suites / 111 tests
passed**; git diff --check passed. No deployment, PR merge or real email sending.
Squash-only merge after approval remains required for historical email artifacts.
