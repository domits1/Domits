SELECT table_schema, table_name
FROM information_schema.tables
WHERE table_schema IN ('test', 'main')
  AND table_name = 'owner_statement_snapshot'
ORDER BY table_schema ASC;

SELECT job_id, status, job_type, object_name, update_time
FROM sys.jobs
WHERE status IN ('submitted', 'processing');

CREATE TABLE IF NOT EXISTS test.owner_statement_snapshot (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  host_id VARCHAR(255) NOT NULL,
  owner_id UUID NOT NULL,
  property_scope TEXT NOT NULL,
  period_start_ms BIGINT NOT NULL,
  period_end_ms BIGINT NOT NULL,
  currency VARCHAR(3) NOT NULL,
  policy_version VARCHAR(100) NOT NULL,
  snapshot_type VARCHAR(50) NOT NULL,
  snapshot_version INTEGER NOT NULL,
  status VARCHAR(20) NOT NULL,
  idempotency_key VARCHAR(255) NOT NULL,
  snapshot_data TEXT NOT NULL,
  generated_at_ms BIGINT NOT NULL,
  created_at BIGINT NOT NULL,
  CONSTRAINT owner_statement_snapshot_period_check_test CHECK (period_end_ms > period_start_ms),
  CONSTRAINT owner_statement_snapshot_version_check_test CHECK (snapshot_version > 0)
);

CREATE UNIQUE INDEX ASYNC IF NOT EXISTS owner_statement_snapshot_host_idempotency_unique_test
ON test.owner_statement_snapshot (host_id, idempotency_key);

CREATE INDEX ASYNC IF NOT EXISTS owner_statement_snapshot_owner_period_idx_test
ON test.owner_statement_snapshot (host_id, owner_id, period_start_ms, id);

SELECT job_id, status, job_type, object_name, update_time
FROM sys.jobs
WHERE object_name LIKE 'test.owner_statement_snapshot%'
ORDER BY update_time ASC;

CREATE TABLE IF NOT EXISTS main.owner_statement_snapshot (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  host_id VARCHAR(255) NOT NULL,
  owner_id UUID NOT NULL,
  property_scope TEXT NOT NULL,
  period_start_ms BIGINT NOT NULL,
  period_end_ms BIGINT NOT NULL,
  currency VARCHAR(3) NOT NULL,
  policy_version VARCHAR(100) NOT NULL,
  snapshot_type VARCHAR(50) NOT NULL,
  snapshot_version INTEGER NOT NULL,
  status VARCHAR(20) NOT NULL,
  idempotency_key VARCHAR(255) NOT NULL,
  snapshot_data TEXT NOT NULL,
  generated_at_ms BIGINT NOT NULL,
  created_at BIGINT NOT NULL,
  CONSTRAINT owner_statement_snapshot_period_check CHECK (period_end_ms > period_start_ms),
  CONSTRAINT owner_statement_snapshot_version_check CHECK (snapshot_version > 0)
);

CREATE UNIQUE INDEX ASYNC IF NOT EXISTS owner_statement_snapshot_host_idempotency_unique
ON main.owner_statement_snapshot (host_id, idempotency_key);

CREATE INDEX ASYNC IF NOT EXISTS owner_statement_snapshot_owner_period_idx
ON main.owner_statement_snapshot (host_id, owner_id, period_start_ms, id);

SELECT job_id, status, job_type, object_name, update_time
FROM sys.jobs
WHERE object_name LIKE 'main.owner_statement_snapshot%'
ORDER BY update_time ASC;

SELECT table_schema, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema IN ('test', 'main')
  AND table_name = 'owner_statement_snapshot'
ORDER BY table_schema ASC, ordinal_position ASC;
