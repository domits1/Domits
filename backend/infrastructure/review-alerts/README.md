# Review alert rollout

## Required before deployment

`Review` selects `published_at` on ordinary reads. Deploying the model before the column
exists breaks review queries, even without alert delivery enabled. If merging triggers
deployment, complete this database step before merge.

1. Apply [20261215_review_published_at.js](../../ORM/migrations/20261215_review_published_at.js)
   to the target database through the existing migration process. It adds nullable BIGINT
   `published_at` to both `test.review` and `main.review` without guessing historical times.
2. Verify the target database using the query below. Require exactly two rows, one for
   each schema, with `data_type = bigint` and `is_nullable = YES`, before deploying.
3. Apply [20261113_create_review_alert.js](../../ORM/migrations/20261113_create_review_alert.js)
   if the alert tables/indexes have not been provisioned. Index creation always uses
   `CREATE INDEX ASYNC IF NOT EXISTS`, matching review_flag; no host detection or wait query.
   Verify the asynchronous index builds completed successfully before enabling a consumer.
4. Apply [20261115_create_review_alert_work.js](../../ORM/migrations/20261115_create_review_alert_work.js)
   before deploying the publication hook, which writes to the work table in the same
   transaction as publication. Verify the work table and due index in both schemas.

```sql
SELECT table_schema, table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema IN ('test', 'main')
  AND table_name = 'review'
  AND column_name = 'published_at'
ORDER BY table_schema;
```

No live migration or database verification was performed as part of this code change.
Do not drop `published_at` during rollback while any deployed code still selects it.

## Required before enabling email delivery

The delivery service sends readable subjects and plain text for all four alert types,
with validated ratings when available and a fixed dashboard link. Missing or invalid
ratings are omitted. Review text, private feedback and internal event keys are excluded.
External delivery remains mocked in tests. The publication hook runs when the worker
code is deployed; scheduled processing is enabled separately as described below.

## Alert API and cursor pagination

This branch provides `GET /reviews/alerts` and `PATCH /reviews/alerts/{id}/read` and
`/dismiss`. GET accepts `status`, `limit` (1-100) and `cursor`; offset is rejected.
The response contains `alerts`, `unread_count`, `limit` and nullable `next_cursor`.
Pass that cursor unchanged with the same status filter for the next page. It anchors
`(created_at, id)` in descending order, so reads/dismissals or newer insertions do not
shift the next page. A full final page may return a cursor followed by an empty page.
Default lists exclude DISMISSED; explicit `status=DISMISSED` can retrieve archived alerts.
Unread counts are a separate current snapshot and may change between requests.

## API Gateway deployment

[template.json](template.json) adds the static alerts path under the existing `/reviews`
resource, an `{id}` resource, and read/dismiss subresources. Each data method uses a
Cognito user-pool authorizer and Lambda proxy integration; OPTIONS is unauthenticated.
Lambda permissions restrict invocation to the API's matching method/path. Supply the
existing RestApiId, ReviewsResourceId, CognitoUserPoolArn and ReviewSystemLambdaArn for
the target environment. Do not create duplicate paths if resources already exist:
import those resources into the stack or reconcile their ownership before provisioning.

Provision the stack, then create a deployment of that REST API to the intended stage
(`aws apigateway create-deployment --rest-api-id <id> --stage-name <stage>`).
Method/resource changes are not public until the API stage is deployed. Verify OPTIONS,
401 without a token, a successful authenticated list, and cross-recipient 404s on that
stage. No live stack deployment, stage deployment or Gateway verification was performed.

## Separate in-app persistence and email claims

Before deploying this version, apply
[20261216_review_alert_email_claim.js](../../ORM/migrations/20261216_review_alert_email_claim.js).
It adds nullable `email_pending BOOLEAN` without a default in both schemas. Existing
alerts remain NULL because they may already have sent email. Only an explicit true is
eligible for an email claim; NULL and false are not. New application inserts set true
for enabled email and false for email opt-outs. The ORM column is nullable with no default.
This matches the [Aurora DSQL ADD COLUMN syntax](https://docs.aws.amazon.com/aurora-dsql/latest/userguide/alter-table-syntax-support.html).

Run the migration in autocommit mode (`migrationsTransactionMode: each` or `none`):
its `transaction=false` flag and active-transaction guard keep each schema's DDL in
its own transaction. Verify `information_schema.columns` reports `boolean`,
`is_nullable=YES` and no column default before deployment. `IF NOT EXISTS` does not
repair a column previously installed with different constraints; inspect/reconcile
that environment separately if the earlier version was already applied.
 Keep delivery consumers paused during migration/application rollout to avoid old
code creating legacy claims while new code is active. Do not roll back this column while
new code is deployed. Migration/application deployment was not performed here.

Preferences determine UNREAD versus DISMISSED before persistence. Email lookup happens
after the in-app alert is saved. Missing email or lookup failure leaves its email pending
and safely retryable. Once an email address is available, a recipient/event-scoped
conditional update clears email_pending atomically before sending; concurrent/repeated
evaluations cannot send twice. An ambiguous send failure retains the claim and requires
manual reconciliation. Observing an email opt-out also cancels an older pending
attempt; opting back in cannot send that same old event. Email opt-outs do not remove
in-app alerts; in-app opt-outs are
hidden in the default list. A preference lookup failure still prevents saving because
we cannot safely infer whether the user allows in-app alerts.

## Status update responses

Changed rows are returned by the recipient-scoped `UPDATE ... RETURNING` statement,
so a successful write is not followed by a separate lookup that could turn success
into a 500. Only an unchanged/idempotent attempt uses a lookup to distinguish an
existing final-state row from a missing/foreign ID; failure there has not saved a change.

## Historical pagination note (resolved)

Offset paging has been replaced with cursor paging. Storage tests cover reading a
row between pages, tied creation times and a newly inserted alert.

## Scheduled alert processing

ReviewSystem dispatches scheduled EventBridge events whose rule ARN ends in
`/domits-review-alerts` to the alert worker. The review alerts CloudFormation stack
creates this rule at `rate(1 minute)`, targets the supplied ReviewSystem Lambda, and
grants invocation to that rule. The release operator deploys the stack with the rule
disabled by default, then updates `ReviewAlertScheduleState=ENABLED` after applying the
migrations and deploying ReviewSystem. Before enabling the rule, set the Lambda's
`REVIEW_DECLINE_THRESHOLD` (greater than 0 and at most 4) and `REVIEW_TREND_MIN_REVIEWS`
(a positive integer) to the target environment's trend policy. Verify the scheduled invocation and worker
logs in the target environment. Only one stack per account and region can own this
fixed rule name; reconcile any existing rule before deploying the stack.

Before deployment, run the work table migration on a test DSQL cluster and verify
that both schemas have a valid `review_alert_work_due` index. The migration targets
both `main` and `test`, so use a separate cluster from production for this check.

Publishing saves the alert work with the review. The scheduled worker handles all delivery.
Publication and overdue jobs retry incomplete alert work, with delays of 1, 5 and
30 minutes after failed attempts. A retry runs on a worker tick after it becomes due,
subject to the batch limit. Missing addresses leave the in-app alert intact and the
email unclaimed. Once an email send is claimed, a later attempt skips that email even
if the send failed. After four unsuccessful work attempts the worker
logs `REVIEW_ALERT_WORK_EXHAUSTED` with the work ID for reconciliation. Exhausting
publication retries still schedules the overdue check with a fresh budget.

Trend scans process up to five pages per scan job per tick and save failed properties
as separate retry jobs when they advance the cursor. Those jobs reuse the original
trend window and backoff schedule, including when a recipient has no email address.
The worker checks each recipient's current access before saving the alert. Resolving
zero recipients completes the job. A recipient lookup exception is a delivery failure.
Each tick removes up to 100 finished work rows and retains the current day's scan
marker to prevent reseeding it.

## Review records

- [Storage/model/migrations](../../../docs/internal/eng-reviews/2026-12-15-90-review-alert-persistence.md)
- [Delivery service](../../../docs/internal/eng-reviews/2026-11-14-review-alert-delivery.md)

- [Alert API and Gateway](../../../docs/internal/eng-reviews/2026-11-15-review-alerts-api.md)
