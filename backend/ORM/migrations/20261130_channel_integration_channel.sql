SELECT table_schema, table_name
FROM information_schema.tables
WHERE table_schema = 'main'
  AND table_name = 'channel_integration_channel';

CREATE TABLE IF NOT EXISTS main.channel_integration_channel (
    id VARCHAR(255) PRIMARY KEY,
    "integrationPropertyId" VARCHAR(255) NOT NULL,
    "domitsPropertyId" VARCHAR(255) NOT NULL,
    "hostId" VARCHAR(255) NOT NULL,
    "channexChannelId" VARCHAR(255) NOT NULL,
    "otaCode" VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL,
    "lastErrorCode" TEXT NULL,
    "disconnectRequestedAt" BIGINT NULL,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" BIGINT NOT NULL,
    "updatedAt" BIGINT NOT NULL
);

SELECT column_name, data_type, character_maximum_length, is_nullable
FROM information_schema.columns
WHERE table_schema = 'main'
  AND table_name = 'channel_integration_channel'
ORDER BY ordinal_position ASC;

CREATE UNIQUE INDEX ASYNC IF NOT EXISTS channel_integration_channel_channel_listing_unique
  ON main.channel_integration_channel ("channexChannelId", "domitsPropertyId");

CREATE INDEX ASYNC IF NOT EXISTS channel_integration_channel_listing_status_idx
  ON main.channel_integration_channel ("domitsPropertyId", status);

SELECT job_id, status, details, job_type, object_name, update_time
FROM sys.jobs
WHERE object_name LIKE 'main.channel_integration_channel%'
ORDER BY update_time ASC;

SELECT c.relname AS index_name, i.indisunique, i.indisvalid
FROM pg_index i
JOIN pg_class c ON c.oid = i.indexrelid
JOIN pg_class t ON t.oid = i.indrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname = 'main'
  AND t.relname = 'channel_integration_channel'
ORDER BY c.relname ASC;

BEGIN;

INSERT INTO main.channel_integration_channel
  (id, "integrationPropertyId", "domitsPropertyId", "hostId", "channexChannelId", "otaCode", status, "lastErrorCode", "disconnectRequestedAt", "createdAt", "updatedAt")
VALUES
  ('smoke-channel-1', 'smoke-mapping-1', 'smoke-listing-1', 'smoke-host', 'smoke-channex-channel', 'AirBNB', 'DISCONNECTING', NULL, 1, 1, 1);

INSERT INTO main.channel_integration_channel
  (id, "integrationPropertyId", "domitsPropertyId", "hostId", "channexChannelId", "otaCode", status, "lastErrorCode", "disconnectRequestedAt", "createdAt", "updatedAt")
VALUES
  ('smoke-channel-2', 'smoke-mapping-2', 'smoke-listing-2', 'smoke-host', 'smoke-channex-channel', 'AirBNB', 'DISCONNECTING', NULL, 1, 1, 1);

INSERT INTO main.channel_integration_channel
  (id, "integrationPropertyId", "domitsPropertyId", "hostId", "channexChannelId", "otaCode", status, "lastErrorCode", "disconnectRequestedAt", "createdAt", "updatedAt")
VALUES
  ('smoke-channel-3', 'smoke-mapping-1', 'smoke-listing-1', 'smoke-host', 'smoke-channex-channel', 'AirBNB', 'DISCONNECTING', NULL, 1, 1, 1);

ROLLBACK;

SELECT COUNT(*) AS smoke_rows
FROM main.channel_integration_channel
WHERE id LIKE 'smoke-%';
