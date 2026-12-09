SELECT table_schema, table_name
FROM information_schema.tables
WHERE table_schema IN ('main', 'test')
  AND table_name = 'unified_message_template'
ORDER BY table_schema ASC;

SELECT job_id, status, details, job_type, object_name, update_time
FROM sys.jobs
WHERE object_name LIKE '%unified_message_template%'
  AND status IN ('submitted', 'processing');

CREATE TABLE IF NOT EXISTS test.unified_message_template (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    host_id VARCHAR(255) NOT NULL,
    title VARCHAR(100) NOT NULL,
    content TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE INDEX ASYNC IF NOT EXISTS unified_message_template_host_idx_test
ON test.unified_message_template (host_id);

SELECT job_id, status, details, job_type, object_name, update_time
FROM sys.jobs
WHERE object_name LIKE 'test.unified_message_template%'
ORDER BY update_time ASC;

CREATE TABLE IF NOT EXISTS main.unified_message_template (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    host_id VARCHAR(255) NOT NULL,
    title VARCHAR(100) NOT NULL,
    content TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE INDEX ASYNC IF NOT EXISTS unified_message_template_host_idx
ON main.unified_message_template (host_id);

SELECT job_id, status, details, job_type, object_name, update_time
FROM sys.jobs
WHERE object_name LIKE 'main.unified_message_template%'
ORDER BY update_time ASC;

SELECT table_schema, column_name, data_type, character_maximum_length, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema IN ('main', 'test')
  AND table_name = 'unified_message_template'
ORDER BY table_schema ASC, column_name ASC;

SELECT n.nspname AS schema_name, c.relname AS index_name, i.indisunique, i.indisvalid
FROM pg_index i
JOIN pg_class c ON c.oid = i.indexrelid
JOIN pg_class t ON t.oid = i.indrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname IN ('main', 'test')
  AND t.relname = 'unified_message_template'
ORDER BY n.nspname ASC, c.relname ASC;

BEGIN;
INSERT INTO test.unified_message_template (id, host_id, title, content, created_at, updated_at)
VALUES ('bbbbbbbb-0000-4000-8000-000000000001', 'smoke-host', 'Check-in', 'Check-in is from 15:00.', 1790000000000, 1790000000000);
INSERT INTO test.unified_message_template (id, host_id, title, content, created_at, updated_at)
VALUES ('bbbbbbbb-0000-4000-8000-000000000002', 'smoke-host', 'Check-in', 'The key is in the box.', 1790000000001, 1790000000001);
SELECT count(*) AS templates_should_be_two
FROM test.unified_message_template
WHERE host_id = 'smoke-host';
ROLLBACK;

BEGIN;
INSERT INTO main.unified_message_template (id, host_id, title, content, created_at, updated_at)
VALUES ('bbbbbbbb-0000-4000-8000-000000000001', 'smoke-host', 'Check-in', 'Check-in is from 15:00.', 1790000000000, 1790000000000);
INSERT INTO main.unified_message_template (id, host_id, title, content, created_at, updated_at)
VALUES ('bbbbbbbb-0000-4000-8000-000000000002', 'smoke-host', 'Check-in', 'The key is in the box.', 1790000000001, 1790000000001);
SELECT count(*) AS templates_should_be_two
FROM main.unified_message_template
WHERE host_id = 'smoke-host';
ROLLBACK;

WITH smoke_ids (id) AS (VALUES ('bbbbbbbb-0000-4000-8000-000000000001'::uuid), ('bbbbbbbb-0000-4000-8000-000000000002'::uuid))
SELECT 'test' AS schema_name,
       (SELECT count(*) FROM test.unified_message_template WHERE id IN (SELECT id FROM smoke_ids)) AS templates_should_be_zero
UNION ALL
SELECT 'main',
       (SELECT count(*) FROM main.unified_message_template WHERE id IN (SELECT id FROM smoke_ids));
