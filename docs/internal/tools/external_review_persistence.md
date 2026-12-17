# External review persistence

The Review System stores imported snapshots in external_review. A companion table keeps imported guest data out of native publication, verification, moderation, analytics, replies and notifications. The native review schema, uniqueness rule and API response fields require no changes. The persistence repository accepts provider-independent input and can ship before the Channex adapter.

The primary key is (property_id, provider, provider_review_id). Its index also supports property-first lookup. The integration provider and OTA source are separate codes, such as CHANNEX and BOOKING_COM. The caller supplies the authenticated owner and the mapped Domits property. Each statement checks current ownership against property.hostid and reads or updates only rows stored for that tenant. A property transfer leaves prior data inaccessible to both tenants until a separately authorized reconciliation.

create ignores duplicate identities. findByIdentity reads one scoped row. update replaces an existing provider snapshot. upsert atomically inserts or updates by primary key, with the shared bounded DSQL conflict retry. Each method returns the affected or found row, or null if no row was returned. Update and upsert ignore older or undated snapshots once a dated snapshot has been stored. For equal timestamps or two undated snapshots, the last accepted snapshot wins. Replaying a snapshot preserves the same stored values.

The original score and supplied maximum are independently stored as exact database decimals. Explicit precision and scale accommodate finite JavaScript number representations without DSQL's default six-place rounding. Missing scores or scales may be stored as null. No normalized score is required because these rows do not feed native ratings. Provider timestamps accept ISO 8601 strings with an explicit offset. Convert documented UTC timestamps without an offset at the integration boundary before calling this repository.

Provider reservation, booking and channel IDs are stored separately from internal booking and guest IDs. Internal IDs remain nullable until a future synchronization workflow validates them against the authorized property. The caller must pass selected provider metadata without secrets or a raw payload. The repository has no public API route and does not serialize its rows into native review responses.

## Migration

Use the repository's migration runner with transaction mode each or none. The migration issues one CREATE TABLE per statement in autocommit. The primary key is created with the empty table, so deployment needs no standalone index build or existing-row rewrite. Apply only after confirming the target environment, both schemas and authorization. Application rollback preserves imported records.

### Preflight

Run the catalog checks below before migration. Confirm main and test each have a native review table and a property table with id and hostid. Record the native columns, constraints and indexes for comparison. An absent external_review table is expected on first installation. If it already exists, confirm its schema and primary key match the migration before relying on IF NOT EXISTS.

```sql
SELECT schema_name FROM information_schema.schemata
WHERE schema_name IN ('main', 'test');

SELECT table_schema, table_name, column_name, data_type, is_nullable,
       numeric_precision, numeric_scale
FROM information_schema.columns
WHERE table_schema IN ('main', 'test')
  AND table_name IN ('property', 'review', 'external_review')
ORDER BY table_schema, table_name, ordinal_position;

SELECT table_schema, table_name, constraint_name, constraint_type
FROM information_schema.table_constraints
WHERE table_schema IN ('main', 'test')
  AND table_name IN ('review', 'external_review')
ORDER BY table_schema, table_name, constraint_name;

SELECT schemaname, tablename, indexname, indexdef FROM pg_indexes
WHERE schemaname IN ('main', 'test') AND tablename IN ('review', 'external_review')
ORDER BY schemaname, tablename, indexname;
```

### Post-migration

Repeat the preflight queries. Verify that native review columns, constraints and indexes match the baseline, and that both external_review tables have a primary key on property_id, provider and provider_review_id in that order. Verify nullable booking_id and guest_id columns and the precision and scale of both score columns. Before enabling a consumer, test create, replay, stale update and unauthorized access against a disposable test property.

Remaining work includes synchronization, resolving booking and guest IDs, category mapping, and product rules for visibility and reply workflows. See the [Channex review payload](https://docs.channex.io/api-v.1-documentation/reviews-collection), [DSQL DDL requirements](https://docs.aws.amazon.com/aurora-dsql/latest/userguide/working-with-ddl.html) and [DSQL numeric types](https://docs.aws.amazon.com/aurora-dsql/latest/userguide/working-with-postgresql-compatibility-supported-data-types.html).
