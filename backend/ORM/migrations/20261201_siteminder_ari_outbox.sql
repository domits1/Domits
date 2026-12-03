-- 2026-12-01 siteminder_ari_outbox table (schemas: test, main)
-- Runbook: docs/internal/tools/dsql_siteminder_ari_outbox_runbook.md
-- Run order:
-- 1) Run this file statement by statement, in order, each statement on its own in autocommit.
--    The test schema first, then main. Never wrap the DDL in BEGIN.
-- 2) After each schema's DDL, re-run its sys.jobs query until every index job reads completed.
--    Before the smoke blocks, every index in the catalog query must show indisvalid = true.
-- 3) The smoke blocks write into test and main inside BEGIN ... ROLLBACK.
--    Run each block as a whole, from BEGIN to its ROLLBACK, so nothing is committed.
-- 4) Finish with the zero-rows check at the end of the file: every count must be 0.

SELECT table_schema, table_name
FROM information_schema.tables
WHERE table_schema IN ('main', 'test')
  AND table_name = 'siteminder_ari_outbox'
ORDER BY table_schema ASC;

SELECT job_id, status, details, job_type, object_name, update_time
FROM sys.jobs
WHERE object_name LIKE '%siteminder_ari_outbox%'
  AND status IN ('submitted', 'processing');

CREATE TABLE IF NOT EXISTS test.siteminder_ari_outbox (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    domitspropertyid VARCHAR(255) NOT NULL,
    datefrom INTEGER NOT NULL,
    dateto INTEGER NOT NULL,
    source VARCHAR(30) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    attemptcount INTEGER NOT NULL DEFAULT 0,
    nextattemptat BIGINT NULL,
    failurereason TEXT NULL,
    createdat BIGINT NOT NULL,
    updatedat BIGINT NOT NULL,
    processedat BIGINT NULL
);

CREATE INDEX ASYNC IF NOT EXISTS siteminder_ari_outbox_ready_idx_test
ON test.siteminder_ari_outbox (status, domitspropertyid, createdat);

CREATE INDEX ASYNC IF NOT EXISTS siteminder_ari_outbox_stale_idx_test
ON test.siteminder_ari_outbox (status, updatedat);

SELECT job_id, status, details, job_type, object_name, update_time
FROM sys.jobs
WHERE object_name LIKE 'test.siteminder_ari_outbox%'
ORDER BY update_time ASC;

CREATE TABLE IF NOT EXISTS main.siteminder_ari_outbox (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    domitspropertyid VARCHAR(255) NOT NULL,
    datefrom INTEGER NOT NULL,
    dateto INTEGER NOT NULL,
    source VARCHAR(30) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    attemptcount INTEGER NOT NULL DEFAULT 0,
    nextattemptat BIGINT NULL,
    failurereason TEXT NULL,
    createdat BIGINT NOT NULL,
    updatedat BIGINT NOT NULL,
    processedat BIGINT NULL
);

CREATE INDEX ASYNC IF NOT EXISTS siteminder_ari_outbox_ready_idx
ON main.siteminder_ari_outbox (status, domitspropertyid, createdat);

CREATE INDEX ASYNC IF NOT EXISTS siteminder_ari_outbox_stale_idx
ON main.siteminder_ari_outbox (status, updatedat);

SELECT job_id, status, details, job_type, object_name, update_time
FROM sys.jobs
WHERE object_name LIKE 'main.siteminder_ari_outbox%'
ORDER BY update_time ASC;

SELECT table_schema, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema IN ('main', 'test')
  AND table_name = 'siteminder_ari_outbox'
ORDER BY table_schema ASC, column_name ASC;

SELECT n.nspname AS schema_name, c.relname AS index_name, i.indisunique, i.indisvalid,
       array_to_string(ARRAY(SELECT a.attname FROM unnest(i.indkey) WITH ORDINALITY AS k(attnum, ord) JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum ORDER BY k.ord), ',') AS key_columns
FROM pg_index i
JOIN pg_class c ON c.oid = i.indexrelid
JOIN pg_class t ON t.oid = i.indrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname IN ('main', 'test')
  AND t.relname = 'siteminder_ari_outbox'
ORDER BY n.nspname ASC, c.relname ASC;

BEGIN;
INSERT INTO test.siteminder_ari_outbox (id, domitspropertyid, datefrom, dateto, source, createdat, updatedat)
VALUES ('aaaaaaaa-0000-4000-8000-000000000001', 'smoke-property', 20270105, 20270108, 'CALENDAR', 1790000000000, 1790000000000);
SELECT status AS default_status_should_be_pending
FROM test.siteminder_ari_outbox
WHERE id = 'aaaaaaaa-0000-4000-8000-000000000001';
SELECT attemptcount AS default_attemptcount_should_be_zero
FROM test.siteminder_ari_outbox
WHERE id = 'aaaaaaaa-0000-4000-8000-000000000001';
ROLLBACK;

BEGIN;
INSERT INTO main.siteminder_ari_outbox (id, domitspropertyid, datefrom, dateto, source, createdat, updatedat)
VALUES ('aaaaaaaa-0000-4000-8000-000000000001', 'smoke-property', 20270105, 20270108, 'CALENDAR', 1790000000000, 1790000000000);
SELECT status AS default_status_should_be_pending
FROM main.siteminder_ari_outbox
WHERE id = 'aaaaaaaa-0000-4000-8000-000000000001';
SELECT attemptcount AS default_attemptcount_should_be_zero
FROM main.siteminder_ari_outbox
WHERE id = 'aaaaaaaa-0000-4000-8000-000000000001';
ROLLBACK;

WITH smoke_ids (id) AS (VALUES ('aaaaaaaa-0000-4000-8000-000000000001'::uuid))
SELECT 'test' AS schema_name,
       (SELECT count(*) FROM test.siteminder_ari_outbox WHERE id IN (SELECT id FROM smoke_ids)) AS rows_should_be_zero
UNION ALL
SELECT 'main',
       (SELECT count(*) FROM main.siteminder_ari_outbox WHERE id IN (SELECT id FROM smoke_ids));
