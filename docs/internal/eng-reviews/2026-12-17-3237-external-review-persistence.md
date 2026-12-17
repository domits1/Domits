# External review persistence foundation

Related issue #3237

Reviewed the feature diff for architecture, code quality, tests and performance. An independent reviewer checked DSQL compatibility, concurrency and ownership. Findings were fixed before publication.

| Finding | Evidence | Resolution |
|---|---|---|
| P1 (10/10) Native constraints cannot represent an unresolved guest or reservation | 20260930_create_reviews.js:11–14 requires booking_id and reviewer_user_id | Keep a companion table in the Review System with nullable local booking and guest links. Native review readers retain their original data source. |
| P2 (10/10) Default DSQL numeric scale can round provider scores | The original migration declared original_score NUMERIC and original_max_score NUMERIC. Aurora DSQL documents a default scale of six. | Specify precision and scale explicitly and verify round trips with a nine-place score. |
| P2 (10/10) A late snapshot could reverse visibility | The original upsert checked only r.host_id = EXCLUDED.host_id and replaced is_hidden along with the other snapshot fields. | Require dates to advance or match once a dated snapshot is stored. The PostgreSQL smoke check verified old and undated writes return no row and preserve visibility. |
| P2 (10/10) The TypeORM runner wraps UPDATE rows | PostgresQueryRunner.js uses result.raw = [raw.rows, raw.rowCount] for UPDATE. | Unwrap the tuple in the repository and cover it in Jest. |

```text
Authenticated owner and mapped listing
  -> Review System repository checks current owner in SQL
  -> atomic external_review write guarded by primary key and stored tenant
```

The repository shares the Review System data source and the existing DSQL conflict retry helper. The property-first primary key supplies uniqueness and the lookup index with no extra index maintenance. Each operation takes one indexed identity lookup or write. Replays keep stored values stable. Concurrent DSQL conflicts receive a bounded retry.

Jest exercises duplicate inserts, identical concurrent conflict retries, input validation, scoped SQL, original scales and migration autocommit. An in-process PostgreSQL run applied and replayed the migration in both schemas, exercised the actual SQL for all repository operations, and checked row count and tenant isolation. Live Aurora DSQL migration and integration remain unverified.

Synchronization, local relationship resolution and publication are deferred. The persistence snapshot has no dependency on the adapter branch, and native workflows retain their existing repository paths.
