SELECT table_schema, column_name, data_type
FROM information_schema.columns
WHERE table_schema IN ('main', 'test')
  AND table_name = 'unified_message'
  AND lower(column_name) = 'platformmessageid'
ORDER BY table_schema ASC;

SELECT schemaname, indexname, indexdef
FROM pg_indexes
WHERE schemaname IN ('main', 'test')
  AND tablename = 'unified_message'
ORDER BY schemaname ASC, indexname ASC;

SELECT job_id, status, details, job_type, object_name, update_time
FROM sys.jobs
WHERE status IN ('submitted', 'processing');

CREATE INDEX ASYNC IF NOT EXISTS unified_message_platform_message_id_idx_test
ON test.unified_message ("platformMessageId");

SELECT job_id, status, details, job_type, object_name, update_time
FROM sys.jobs
WHERE object_name LIKE 'test.unified_message%'
ORDER BY update_time ASC;

CREATE INDEX ASYNC IF NOT EXISTS unified_message_platform_message_id_idx
ON main.unified_message ("platformMessageId");

SELECT job_id, status, details, job_type, object_name, update_time
FROM sys.jobs
WHERE object_name LIKE 'main.unified_message%'
ORDER BY update_time ASC;

SELECT n.nspname AS schema_name, c.relname AS index_name, i.indisunique, i.indisvalid
FROM pg_index i
JOIN pg_class c ON c.oid = i.indexrelid
JOIN pg_class t ON t.oid = i.indrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname IN ('main', 'test')
  AND t.relname = 'unified_message'
  AND c.relname LIKE 'unified_message_platform_message_id_idx%'
ORDER BY n.nspname ASC;

EXPLAIN
SELECT id, "threadId"
FROM main.unified_message
WHERE "platformMessageId" = 'wamid.example'
ORDER BY "createdAt" DESC
LIMIT 1;
