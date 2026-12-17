DROP INDEX IF EXISTS main.owner_statement_snapshot_owner_period_idx;
DROP INDEX IF EXISTS main.owner_statement_snapshot_host_idempotency_unique;
DROP TABLE IF EXISTS main.owner_statement_snapshot;

DROP INDEX IF EXISTS test.owner_statement_snapshot_owner_period_idx_test;
DROP INDEX IF EXISTS test.owner_statement_snapshot_host_idempotency_unique_test;
DROP TABLE IF EXISTS test.owner_statement_snapshot;
