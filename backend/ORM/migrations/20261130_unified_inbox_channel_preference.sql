SELECT table_schema, table_name
FROM information_schema.tables
WHERE table_schema IN ('main', 'test')
  AND table_name = 'unified_inbox_channel_preference'
ORDER BY table_schema ASC;

SELECT job_id, status, details, job_type, object_name, update_time
FROM sys.jobs
WHERE object_name LIKE '%unified_inbox_channel_preference%'
  AND status IN ('submitted', 'processing');

CREATE TABLE IF NOT EXISTS test.unified_inbox_channel_preference (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    host_id VARCHAR(255) NOT NULL,
    platform VARCHAR(50) NOT NULL,
    enabled BOOLEAN NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE UNIQUE INDEX ASYNC IF NOT EXISTS unified_inbox_channel_preference_host_platform_unique_test
ON test.unified_inbox_channel_preference (host_id, platform);

SELECT job_id, status, details, job_type, object_name, update_time
FROM sys.jobs
WHERE object_name LIKE 'test.unified_inbox_channel_preference%'
ORDER BY update_time ASC;

CREATE TABLE IF NOT EXISTS main.unified_inbox_channel_preference (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    host_id VARCHAR(255) NOT NULL,
    platform VARCHAR(50) NOT NULL,
    enabled BOOLEAN NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE UNIQUE INDEX ASYNC IF NOT EXISTS unified_inbox_channel_preference_host_platform_unique
ON main.unified_inbox_channel_preference (host_id, platform);

SELECT job_id, status, details, job_type, object_name, update_time
FROM sys.jobs
WHERE object_name LIKE 'main.unified_inbox_channel_preference%'
ORDER BY update_time ASC;

SELECT table_schema, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema IN ('main', 'test')
  AND table_name = 'unified_inbox_channel_preference'
ORDER BY table_schema ASC, column_name ASC;

SELECT n.nspname AS schema_name, c.relname AS index_name, i.indisunique, i.indisvalid
FROM pg_index i
JOIN pg_class c ON c.oid = i.indexrelid
JOIN pg_class t ON t.oid = i.indrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname IN ('main', 'test')
  AND t.relname = 'unified_inbox_channel_preference'
ORDER BY n.nspname ASC, c.relname ASC;

BEGIN;
INSERT INTO test.unified_inbox_channel_preference (id, host_id, platform, enabled, updated_at)
VALUES ('aaaaaaaa-0000-4000-8000-000000000001', 'smoke-host', 'CHANNEX', false, 1790000000000);
INSERT INTO test.unified_inbox_channel_preference (id, host_id, platform, enabled, updated_at)
VALUES ('aaaaaaaa-0000-4000-8000-000000000002', 'smoke-host', 'WHATSAPP', true, 1790000000000);
INSERT INTO test.unified_inbox_channel_preference (id, host_id, platform, enabled, updated_at)
VALUES ('aaaaaaaa-0000-4000-8000-000000000003', 'smoke-host', 'CHANNEX', true, 1790000000001)
ON CONFLICT DO NOTHING;
SELECT count(*) AS preferences_should_be_two
FROM test.unified_inbox_channel_preference
WHERE host_id = 'smoke-host';
SELECT enabled AS channex_should_be_false
FROM test.unified_inbox_channel_preference
WHERE host_id = 'smoke-host' AND platform = 'CHANNEX';
INSERT INTO test.unified_inbox_channel_preference (id, host_id, platform, enabled, updated_at)
VALUES ('aaaaaaaa-0000-4000-8000-000000000004', 'smoke-host', 'WHATSAPP', false, 1790000000002)
ON CONFLICT (host_id, platform) DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = EXCLUDED.updated_at;
SELECT count(*) AS preferences_should_still_be_two
FROM test.unified_inbox_channel_preference
WHERE host_id = 'smoke-host';
SELECT enabled AS whatsapp_should_be_false
FROM test.unified_inbox_channel_preference
WHERE host_id = 'smoke-host' AND platform = 'WHATSAPP';
ROLLBACK;

BEGIN;
INSERT INTO main.unified_inbox_channel_preference (id, host_id, platform, enabled, updated_at)
VALUES ('aaaaaaaa-0000-4000-8000-000000000001', 'smoke-host', 'CHANNEX', false, 1790000000000);
INSERT INTO main.unified_inbox_channel_preference (id, host_id, platform, enabled, updated_at)
VALUES ('aaaaaaaa-0000-4000-8000-000000000002', 'smoke-host', 'WHATSAPP', true, 1790000000000);
INSERT INTO main.unified_inbox_channel_preference (id, host_id, platform, enabled, updated_at)
VALUES ('aaaaaaaa-0000-4000-8000-000000000003', 'smoke-host', 'CHANNEX', true, 1790000000001)
ON CONFLICT DO NOTHING;
SELECT count(*) AS preferences_should_be_two
FROM main.unified_inbox_channel_preference
WHERE host_id = 'smoke-host';
SELECT enabled AS channex_should_be_false
FROM main.unified_inbox_channel_preference
WHERE host_id = 'smoke-host' AND platform = 'CHANNEX';
INSERT INTO main.unified_inbox_channel_preference (id, host_id, platform, enabled, updated_at)
VALUES ('aaaaaaaa-0000-4000-8000-000000000004', 'smoke-host', 'WHATSAPP', false, 1790000000002)
ON CONFLICT (host_id, platform) DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = EXCLUDED.updated_at;
SELECT count(*) AS preferences_should_still_be_two
FROM main.unified_inbox_channel_preference
WHERE host_id = 'smoke-host';
SELECT enabled AS whatsapp_should_be_false
FROM main.unified_inbox_channel_preference
WHERE host_id = 'smoke-host' AND platform = 'WHATSAPP';
ROLLBACK;

WITH smoke_ids (id) AS (VALUES ('aaaaaaaa-0000-4000-8000-000000000001'::uuid), ('aaaaaaaa-0000-4000-8000-000000000002'::uuid), ('aaaaaaaa-0000-4000-8000-000000000003'::uuid), ('aaaaaaaa-0000-4000-8000-000000000004'::uuid))
SELECT 'test' AS schema_name,
       (SELECT count(*) FROM test.unified_inbox_channel_preference WHERE id IN (SELECT id FROM smoke_ids)) AS preferences_should_be_zero
UNION ALL
SELECT 'main',
       (SELECT count(*) FROM main.unified_inbox_channel_preference WHERE id IN (SELECT id FROM smoke_ids));
