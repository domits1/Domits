# Review alert persistence

Pull request: #3902
Issue: #90
Reviewed commit: `d9e0f561d` plus the working-tree feedback fixes dated 2026-12-15.
Result: concrete findings fixed locally; hosted CI awaits the next push. No live DSQL migration was run.
Scope: `Review_Alert`, registration in `Tables`, alert migration/repository/tests, and publication timestamp and rule-key follow-ups.

## Findings

| Severity | Where and evidence | Finding | Decision |
|---|---|---|---|
| P1 (10/10) | `20261113_create_review_alert.js`, former `SELECT sys.wait_for_job($1) AS ready` | Migration assumed a SELECT result contract; the mock accepted that assumption. | Removed waiting. The migration always submits six `CREATE INDEX ASYNC IF NOT EXISTS` statements, consistent with the review-flag migration. Strict test rejects any other statement. |
| P2 (10/10) | `reviewAlertRepository.js:23`, `return withDsqlRetry(...)` | Repository repeated the shared conflict retry implementation without its wait. | Reuse `.shared/dsqlRetry.js`. Tests cover 40001, OC001, exhaustion and unrelated failures. |
| P2 (10/10) | `reviewAlertRules.js:30`, `eventKey: createHash("sha256")` | JSON identities with valid 255-character IDs exceeded the storage column limit. | Hash the complete structured identity into 64 hex characters. Test all four candidates with maximum-length IDs; publication, recipient and period changes still change identity. No delivery callers exist, so no deployed alert-key conversion is needed in this PR. |
| P2 (10/10) | `test/ORM/reviewEntities.test.js`, initial migration comparison | CI compared the new publication column to the original CREATE TABLE migration. | Exclude later-added columns from that historical comparison, test the publication migration separately, and include the new transformer in numeric/null checks. |
| P2 (9/10) | `reviewAlertRepository.test.js`, worker `PRAGMA busy_timeout = 5000` | SQLite lock waiting depended on a constructor option unavailable in some Node versions. | Set SQLite busy_timeout explicitly on every connection, including concurrent workers. Retain the eight-worker uniqueness test. |
| P3 (10/10) | `20261113_create_review_alert.js:18-19`, recipient index | DESC is unnecessary for the contract and raised a DSQL compatibility concern. | Use ordinary index columns; repository retains explicit DESC ordering with ID as tie-breaker. |

## Architecture and existing behavior

Reuse the shared DSQL retry helper, TypeORM metadata/SQL generation, and existing transactional
publication path. `Review_Alert` is registered in `Tables`. The model and migration agree on
columns and the `(recipient_user_id, event_key)` uniqueness boundary.

`reviewAlertRepository.js:35` uses `ON CONFLICT ... DO NOTHING`; duplicate workers do not overwrite
read/dismiss status. At lines 46 and 57, reads and writes constrain `recipient_user_id`.
The repository is a storage primitive: a future authenticated caller must supply the actual user ID.

Publication stores nullable `Review.publishedAt` atomically, retaining it during later updates.
Historical times remain unknown rather than being inferred from mutable `updated_at`.

## Code quality and performance

Pagination is bounded to 100 rows. Ordering uses `created_at` and `id` for deterministic ties.
There is no pre-insert lookup or N+1 query. Conflict retries are bounded and use shared jitter.
IDs and event keys are validated before storage. Rules hash JSON arrays, preserving unambiguous
identity while bounding indexed key size. Offset pagination can become costly at large offsets;
Filtered offset pages can skip an alert if another alert changes status between pages.
A `(created_at, id)` cursor is required before exposing an alert-list endpoint.

## Failure modes

| Path | Test and handling | Visible result |
|---|---|---|
| Two inserts for the same recipient/event | Eight SQLite workers execute generated INSERT SQL; unique key and conflict clause arbitrate | One insert returns true; others return false |
| Duplicate after dismissal | Duplicate-storage test; no update on conflict | Dismissed alert remains dismissed |
| Wrong recipient or repeated status transition | Read/dismiss tests; recipient and source-status predicates | False, no state change |
| Invalid IDs/type/pagination | Validation tests; reject before SQL | Caller receives an error |
| DSQL concurrency conflict | Both codes, retry limit and non-conflict tests; shared helper | Retry, then propagate after exhaustion |
| Long valid review identity | Maximum-ID rule test; SHA-256 key fits VARCHAR(255) | Candidate has a bounded stable key |
| Index submission failure | Query errors propagate; no fabricated readiness result | Migration fails for the operator |
| Index build still running after submission | Not a live deployment test | Operator must verify index completion before enabling any future consumer |
| Missing publication time or response list | Rule tests return no candidate | No alert from incomplete context |

## Data flow

```text
Future trusted caller (not implemented)
  -> pure rule candidate -> createAlertIfMissing
  -> INSERT + recipient/event unique constraint -> UNREAD
Recipient-scoped management -> READ -> DISMISSED
                            -> DISMISSED
```

## Not in scope

- Scheduler, endpoints, rule/repository wiring, notification delivery and user-visible alerts: no consumer exists yet.
- Applying migrations to a live database or verifying asynchronous build completion: deployment work.
- Historical publication-time backfill: no reliable source exists in this schema.
- Host response drafts, email Lambda relocation and Login.js: absent from the diff against acceptance.

## Validation

- Four focused suites passed: 160 tests covering repository, rules, ReviewSystem entities and shared retry.
- ORM schema/migration and repository verification also passed: 2 suites, 29 tests. Across the two runs, all five relevant suites passed.
- SQLite verifies generated PostgreSQL insert/update SQL and uniqueness behavior; it does not certify Aurora DSQL compatibility.
- Hosted run 49550968218 had one failing test (historical review schema comparison), 649 passing suites.
  The failure is addressed here; a new hosted run requires committing and pushing these changes.

## Lambda package boundary follow-up

The shared retry import must resolve inside the uploaded ReviewSystem package.
`packageForUpload.js` copies shared helpers to the package root `.shared` directory;
from `data/reviewAlertRepository.js`, use `../.shared/dsqlRetry.js`. The former
`../../.shared/dsqlRetry.js` resolved in the source tree but escaped the deployed package.
Jest's shared-helper mapper hid this in the focused repository tests; the existing
`lambdaImportBoundary.test.js` catches it without changing its assertions.

## Delivery-branch follow-up

The previous persistence PR is merged. On `feat/review-alert-delivery`, index creation now
always uses ASYNC, independent of host metadata; tests cover missing host, localhost and DSQL.
The [rollout instructions](../../../backend/infrastructure/review-alerts/README.md) require the
publication-column migration and database verification before model deployment (before merge
if merge deploys automatically). Live migration status is unverified. No alert-list endpoint
exists; cursor paging is recorded as a prerequisite for that endpoint.
