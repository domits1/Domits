# Property-level review request scheduling

Pull request: #3649
Issue: #90
Reviewed commit: b8d925702d9c271fa341d0ba7bf832b97ff630df
Baseline: origin/acceptance at eba5435d79b1448b77de654e879a852a4ac7327d
Scope: current branch merge-base diff; 15 files, 463 insertions, 6 deletions.
Result: initial review found no blockers; subsequent feedback identified two confirmed migration/default defects. Source fixes and regression tests added; live DSQL test-schema verification remains pending.

## Findings

The initial review missed the DSQL-specific ADD COLUMN limitation and the resulting legacy-NULL behavior. The generated-SQL and mocked-migration tests did not establish runtime compatibility. This is a rerun on 2026-12-02 after the PR was opened; it does not establish when the original review ran.

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (10/10) | backend/ORM/migrations/20261022_review_request_schedule.js, original lines 4-5 | ADD COLUMN includes NOT NULL and DEFAULT, absent from DSQL's supported ADD COLUMN grammar. Original text: `review_requests_enabled BOOLEAN NOT NULL DEFAULT TRUE` and `review_request_delay_hours INTEGER NOT NULL DEFAULT 0`. | Corrected to nullable ADD COLUMN and separate SET DEFAULT, with transaction=false and an active-transaction guard for both directions. Runbook requires independent commits and test verification before main. Actual DSQL execution remains unverified because AWS credentials are unavailable. |
| P1 (10/10) | backend/functions/ReviewSystem/data/reviewRepository.js, original lines 253,285-286 | Original read returned `enabled: row.review_requests_enabled, delayHours: row.review_request_delay_hours`; SQL required `schedule.review_requests_enabled = TRUE` and added the raw delay. Legacy NULL columns would suppress requests. | Added ?? defaults in repository reads and COALESCE for both candidate predicates; entity marks columns nullable. Regression exercises the real repository read and service due check with NULL/NULL, explicit false and configured delay. Existing SQL assertions now require COALESCE. |

AWS source: [ALTER TABLE](https://docs.aws.amazon.com/aurora-dsql/latest/userguide/alter-table-syntax-support.html). It lists bare ADD COLUMN and separate SET DEFAULT, and states defaults do not change existing rows.

The November 21 report reviewed a much broader historical diff. Its missing IsNull import and runbook findings are resolved in this tree. Its email deployment and root fixture findings concern inherited code outside the current acceptance diff; this review does not certify their resolution. This report supersedes the older report's pending completion status for the current scheduling diff only.

## Four passes

1. Architecture: existing authenticated GET/PATCH review routes, service validation and repository ownership checks are reused. Owners and active Property Operations Managers can configure their host's properties. Model and migration agree on enabled/zero-delay defaults. Fresh eligibility checks surround the existing conditional claim and delivery flow.
2. Code quality: inspected the delay allowlist, extra-field rejection, missing-property handling, unsent-only release predicate, completion protection, UI loading/retry/save errors, and property-keyed component lifecycle. No concrete defect found.
3. Tests: inspected controller/service validation and authorization tests, actual repository release execution, generated authorization/candidate SQL, migration defaults and frontend load/save/retry tests. Mocked SQL assertions are not live database execution.
4. Performance: enabled/due predicates run before the existing fifty-candidate limit. Processing remains sequential and bounded. Each eligible candidate adds a settings read before claim and another before delivery; production latency and capacity remain unmeasured.

## What already exists

Reuses ReviewSystem authentication/routing, Property and Team_Member, completed-stay eligibility, Review_Request conditional claims and attempt limits, notifier delivery, existing review exclusion and the property editor's Policies tab. No new package, worker or independent scheduling system is introduced.

## Decisions

Context: scheduling must respect host settings without weakening the inherited delivery guarantees. Options: a new queue per property, or predicates and fresh checks within the existing worker. Choice represented by this implementation: reuse the worker and preserve processing-attempt accounting. Consequences: settings changes can defer/release unsent claims; they cannot recall an in-flight email. Ambiguous delivery still requires manual reconciliation. This review found no reason to replace that design.

## Failure modes

| Path / realistic failure | Test coverage | Handling | User/operator visibility |
|---|---|---|---|
| Read/write by unauthorized caller or missing property | Service/controller and authorization SQL tests | Reject before settings access | API error displayed by UI |
| Invalid enabled/delay payload | Service/controller tests; not every malformed combination enumerated | Boolean and delay allowlist, extra-field rejection | 400 and alert |
| Loading preferences fails | Frontend regression | Catch and retry | Alert and Retry button |
| Saving preferences fails | Frontend regression | Preserve chosen settings; re-enable form | Alert; user can retry |
| Property disabled or delay extended after selection/claim | Due/disabled and pre-send change tests; real release regression | Recheck and conditionally release unsent SENDING claim | DEFERRED result; no email |
| Duplicate worker or review completed concurrently | Existing automated-request tests | Conditional claims, existing-review check and completion-safe updates | Skip/cancel; no automatic reopening of completed request |
| Database lookup or notifier fails | Existing automated-request failure tests | Preparation retry bounded by attempt policy; uncertain sends retained for reconciliation | Structured failure logs; guest may receive nothing |
| Worker runs short of time or crashes after claiming | Budget regressions; no live crash test | Existing time checks and retained claim policy | Budget/failure diagnostics; operator reconciliation |
| Migration absent or scheduler not activated | Migration call assertions only; no live deployment test | Runbook requires migration before deployment and controlled activation | Database/invocation errors or no requests; deployment gate remains operational |

## Diagrams

```text
Policies tab ▶ ReviewSchedule ▶ authenticated GET/PATCH /reviews
                                      ▼
                      ownership/membership + validation
                                      ▼
                          Property schedule columns

EventBridge ▶ enabled/due candidates (limit 50)
                           ▼
                 fresh settings/eligibility
                           ▼
                    conditional claim
                           ▼
             fresh booking/review/settings check
                  ▼                      ▼
          disabled/deferred           eligible
                  ▼                      ▼
           release unsent             notifier
                                         ▼
                              existing acknowledgement
```

## Not in scope

- Live migration, AWS configuration, scheduler activation and email delivery: this source review does not verify deployed state; the checked-in runbook defines the rollout prerequisites.
- Historical email-source deployment and personal test artifacts: inherited in acceptance, outside the confirmed current branch diff; older unresolved findings remain historical evidence.
- Full browser/device testing and real network cancellation: component tests do not establish responsive layout or end-to-end behavior.
- Production query plans, latency and full-batch capacity: no production workload available in this local review.
- Retry/reminder redesign: preserve the existing bounded-attempt and uncertain-delivery policy rather than expand this scheduling change.

## Independent second opinion

A separate reviewer inspected the current scheduling diff and found no new blocking defects. It confirmed the IsNull import/release regression, authorization query, pre-limit schedule filtering, pre-send settings check and property-keyed UI. No substantive disagreement. That reviewer did not run tests or verify live infrastructure.

## Validation

- Frontend: `npm test -- --watchAll=false --runInBand --testPathPattern=features/review/tests/ReviewSchedule.test.js` — 1 suite, 3 tests passed.
- `git diff --check origin/acceptance...HEAD` passed.
- Backend: `npm test -- --runInBand test/ReviewSystem` — 28 suites, 603 tests passed. Expected error-path logs appeared in passing tests.

## Feedback follow-up

- Migration/NULL fixes: targeted backend scheduling, repository and automated-request suites passed: 3 suites / 126 tests. These are local tests, not live DSQL execution.
- After the feedback changes, frontend ReviewSchedule passed again: 1 suite / 3 tests. Working-tree whitespace checks passed.
- Deleted property: processReviewRequests already catches each candidate's failure and continues with RECONCILIATION_REQUIRED. Added a regression proving that the next candidate still sends.
- Identity: confirmed the source mismatch: ReviewSystem uses authorizer sub; PropertyHandler uses Cognito Username. The frontend effective-host hook also uses sub. No real POM account/pool equality was verified; do not infer equality or broaden authorization without that evidence.
- Non-POM co-host visibility: retained server access rules; the frontend now explains that preferences require an owner or active Property Operations Manager, rather than displaying only Property not found.
- Feature dependency: ReviewSchedule now owns its button CSS instead of importing a hostdashboard CSS module.
- Two saves: added explicit text that review preferences save separately from other property policies. Full Policies screenshot/device verification remains pending; no authenticated browser session was used.
- PR-limit notice: GitHub reported PR #3649 OPEN with closedAt null on this check; 17 non-bot, non-hotfix/release PRs were counted. The pasted closure notice does not describe the current state; no other PRs were changed.
