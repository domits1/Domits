# Review Alerts API: engineering review

Pull request: #3908. Issue: #90.
Date: 2026-12-16. Reviewed target: current `feat/review-alert-api` working tree.
Result: review findings addressed in code, tests and tracked infrastructure; live deployment remains unverified.

## Findings and decisions

| Severity | Evidence | Finding and resolution |
|---|---|---|
| P1 (10/10) | `reviewAlertRepository.getAlertsForRecipient`, two recipient-scoped WHERE branches | Offset pagination skipped unread alerts after status changes. Replaced with `(created_at, id)` cursor pagination. An encoded cursor is validated and tied to the status filter; no client-supplied recipient is accepted. A storage-backed API test reads a row between pages and inserts a newer row, with tied timestamps. |
| P1 (10/10) | `ReviewAlertNotificationService.deliver`, persistence before `GetUserInfo` | Email lookup errors and missing email prevented in-app delivery. Persist the in-app row first; resolve email and claim its attempt independently. A new `email_pending` column supports retries of lookup failures and atomic at-most-once attempts. Existing rows remain NULL; claims require true to prevent legacy-email replay. |
| P1 (10/10) | `infrastructure/review-alerts/template.json`, authenticated GET/PATCH methods | Lambda routes alone were inaccessible through Gateway. Added CloudFormation resources, Cognito authorizer, AWS_PROXY integration, method/path-scoped Lambda permissions and unauthenticated OPTIONS. Template tests verify each route and authorizer; actual provisioning/stage deployment is still required. |
| P2 (10/10) | Repository default `status: Not("DISMISSED")` | In-app opt-out rows leaked into default lists. Default lists hide them; explicit archived status remains supported. |
| P2 (10/10) | `reviewAlertsApi.test.js`, stateful repeated PATCH test | Old repeat test preloaded the final status and accepted two no-op writes. New fixture starts UNREAD, changes state/time on the first write, returns false on repeat and verifies both results. READ-filter test now returns a READ row. |
| P3 (10/10) | Review record and rollout README | Stale pending findings, missing PR number, and no-endpoint text corrected. PR title follows `feat(reviews): add recipient-scoped review alert API (#90)`. |

## Architecture and reuse

Verified Cognito token subject remains the only recipient identity. All list, count,
read, dismiss and email-claim queries constrain the recipient. Public DTOs exclude
recipient ID, event key, email_pending, private feedback and internal delivery data.
Reuse shared DSQL retries, the recipient/time/ID index, existing email infrastructure,
Lambda packaging and authentication/error handling. No review response or scheduler
infrastructure is removed by these feedback fixes.

Cursor pages request rows strictly older than the last `(created_at, id)` tuple.
The cursor binds the status filter and rejects malformed timestamps and IDs. It is not
authorization: every query still filters the verified recipient. Limit is capped at 100.
Concurrent count/page reads are independent snapshots. New alerts appear on refresh;
status changes cannot shift an offset because offsets are no longer used.

```text
Gateway + Cognito -> token subject -> cursor validation -> scoped list/count -> DTO
preferences -> persist UNREAD/DISMISSED -> email lookup -> atomic email claim -> send
                                             failure -> keep pending for replay
                                             send failure -> retain claim, reconcile
```

## Failure modes and validation

- Bad token/query/cursor/ID: 401 or 400 before storage; malformed/mismatched-filter tests.
- Missing/foreign alert: same 404; recipient SQL scope and status-transition tests.
- Read/dismiss: changed rows come from scoped UPDATE RETURNING, avoiding a post-commit lookup failure. Replays use scoped lookup only after no change; no reopening or timestamp churn.
- Status change between pages: storage-backed cursor regression; no skipped older unread row.
- In-app opt-out: DISMISSED stays hidden by default; explicit status query is supported.
- Email unavailable or lookup error: saved in-app alert remains; pending attempt retries safely.
- Duplicate workers/replays: unique alert insert and conditional email claim arbitrate; service and storage tests.
- Email claim or transport error: contained failure; no send if claim fails; ambiguous send is never automatically retried.
- Legacy alert: nullable migration leaves pending=NULL; claims require true, so a possibly sent email is not replayed.
- Preference lookup error: no persistence because visibility preference is unknown; error is contained and retryable.
- Database failures: generic 500 without dependency details; injected failure coverage remains.
- Missing column or Gateway deployment: operational prerequisite, not certified by unit tests. Follow the rollout README.

## Rollout and limits

Apply both `20261215_review_published_at.js` and `20261216_review_alert_email_claim.js`
before this application version goes live. Pause consumers during schema/application
rollout; legacy writers do not populate pending attempts. Renew AWS credentials before
read-only schema verification: earlier attempts failed with expired SSO/invalid credentials.
No live migration, AWS resource change or public route verification is claimed.

Gateway resources attach to an existing REST API/reviews resource. Supply environment
parameters, reconcile any existing path ownership, provision the stack and deploy the
API stage. Review the [rollout README](../../../backend/infrastructure/review-alerts/README.md).

The runtime-import preflight stages the Lambda and shared helpers, uses real Node imports,
checks ORM registration and verifies unauthenticated 401; the package boundary assertion
remains intact. Declining-rating emails format averages to one decimal without altering
rule precision. Public email content excludes private review data.

## Not in scope

- Frontend, alert generation/publication hooks, scheduler activation and live deployment.
- Retention, cursor snapshots and transactional page/count consistency.
- Automatic retries after ambiguous email send failure; manual reconciliation is required.

## Validation

Seven targeted suites passed: 198 tests covering API validation, storage-backed cursor/status
changes, delivery/retry claims, ORM, real-Node packaging and Gateway configuration.
`git diff --check` passed. Tests stub external AWS/database I/O except the SQLite-backed
generated-SQL checks and fresh-Node runtime import preflight. PR #3908 title was updated
on GitHub; code, migration and infrastructure changes remain local until committed/pushed.

## DSQL migration and response follow-up

The prior inline NOT NULL/DEFAULT clause was incompatible with the documented
[Aurora DSQL ADD COLUMN grammar](https://docs.aws.amazon.com/aurora-dsql/latest/userguide/alter-table-syntax-support.html).
The migration now adds only `email_pending BOOLEAN`. ORM metadata is nullable and
has no default. A transaction=false flag and active-transaction guard enforce
DSQL's one-DDL-statement-per-transaction limit. A strict SQL contract test checks
both schemas, rejects active transactions and tests rollback separately; SQLite
storage coverage also confirms legacy rows stay NULL and cannot claim email.
No database migration has been run or certified on a live DSQL environment.

Email-disabled inserts explicitly use pending=false, and delivery cancels any older
pending attempt before returning EMAIL_DISABLED. Regression cases cover legacy
boolean and per-channel opt-outs, later opt-in and a previously failed email lookup.

PATCH now uses a recipient-scoped conditional UPDATE with RETURNING for the changed
row. It returns 200 without a post-write read; tests make that lookup fail and verify
it is never called on a changed row. On an idempotent no-change attempt only, scoped
lookup distinguishes current state from missing/foreign IDs. Existing boolean
repository status methods retain their contracts for internal callers.

Follow-up validation: API, repository/migration and notification suites passed: 3 suites,
99 tests. After simplifying the pending-lookup regression, the notification suite passed
again (39 tests). `git diff --check` passed. Live DSQL execution remains unverified.
