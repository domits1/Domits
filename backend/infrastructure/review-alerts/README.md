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
External delivery remains mocked in tests; no publication hook or scheduled consumer
has been enabled by this change.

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
It adds `email_pending BOOLEAN NOT NULL DEFAULT FALSE` in both schemas. Existing alerts
stay false because they may already have sent email. Only new application inserts set
true. Keep delivery consumers paused during migration/application rollout to avoid old
code creating legacy claims while new code is active. Do not roll back this column while
new code is deployed. Migration/application deployment was not performed here.

Preferences determine UNREAD versus DISMISSED before persistence. Email lookup happens
after the in-app alert is saved. Missing email or lookup failure leaves its email pending
and safely retryable. Once an email address is available, a recipient/event-scoped
conditional update clears email_pending atomically before sending; concurrent/repeated
evaluations cannot send twice. An ambiguous send failure retains the claim and requires
manual reconciliation. Email opt-outs do not remove in-app alerts; in-app opt-outs are
hidden in the default list. A preference lookup failure still prevents saving because
we cannot safely infer whether the user allows in-app alerts.

## Historical pagination note (resolved)


Offset paging has been replaced with cursor paging. Storage tests cover reading a
row between pages, tied creation times and a newly inserted alert.

## Review records

- [Storage/model/migrations](../../../docs/internal/eng-reviews/2026-12-15-90-review-alert-persistence.md)
- [Delivery service](../../../docs/internal/eng-reviews/2026-11-14-review-alert-delivery.md)

- [Alert API and Gateway](../../../docs/internal/eng-reviews/2026-11-15-review-alerts-api.md)
