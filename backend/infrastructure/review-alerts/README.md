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

The delivery service currently sends a JSON body and technical alert-type subject.
Before connecting a publication hook or scheduled consumer, replace these with readable,
alert-specific email subjects and text. Preserve the content allowlist and fixed dashboard
link; do not include review text or private feedback. Verify all four alert types and
missing-score handling before activation.

## Endpoint follow-up

There is no alert-list endpoint in this branch. Before adding one, replace filtered
offset paging with a cursor on `(created_at, id)`. Marking a row read between pages
removes it from an UNREAD result set and shifts offsets, potentially skipping an alert.
Use the last returned tuple to select older rows, retaining the authenticated recipient
and status predicates. Test status changes, tied creation timestamps and concurrent inserts.

## Review records

- [Storage/model/migrations](../../../docs/internal/eng-reviews/2026-12-15-90-review-alert-persistence.md)
- [Delivery service](../../../docs/internal/eng-reviews/2026-11-14-review-alert-delivery.md)
