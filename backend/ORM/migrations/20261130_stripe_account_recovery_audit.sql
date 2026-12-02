-- 2026-11-30 Stripe connected-account recovery audit table (schemas: test, main)
-- Runbook: docs/internal/tools/dsql_stripe_account_recovery_audit_runbook.md
-- Follow with 20261202_stripe_account_recovery_country_metadata.sql to upgrade
-- an already-created six-column table before deploying the country-mismatch code.
-- Run each DDL statement on its own in autocommit. The smoke blocks are DML only
-- and must each be run from BEGIN through ROLLBACK. Finish with the zero-row check.

SELECT table_schema, table_name
FROM information_schema.tables
WHERE table_schema IN ('main', 'test')
  AND table_name = 'stripe_account_recovery_audit'
ORDER BY table_schema ASC;

CREATE TABLE IF NOT EXISTS test.stripe_account_recovery_audit (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id VARCHAR(255) NOT NULL,
  previous_account_id VARCHAR(255) NOT NULL,
  new_account_id VARCHAR(255) NOT NULL,
  stripe_request_id VARCHAR(255) NULL,
  recovery_reason VARCHAR(64) NOT NULL,
  previous_country VARCHAR(2) NULL,
  new_country VARCHAR(2) NULL,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS main.stripe_account_recovery_audit (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id VARCHAR(255) NOT NULL,
  previous_account_id VARCHAR(255) NOT NULL,
  new_account_id VARCHAR(255) NOT NULL,
  stripe_request_id VARCHAR(255) NULL,
  recovery_reason VARCHAR(64) NOT NULL,
  previous_country VARCHAR(2) NULL,
  new_country VARCHAR(2) NULL,
  created_at BIGINT NOT NULL
);

SELECT table_schema, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema IN ('main', 'test')
  AND table_name = 'stripe_account_recovery_audit'
ORDER BY table_schema ASC, column_name ASC;

BEGIN;
INSERT INTO test.stripe_account_recovery_audit (
  id, user_id, previous_account_id, new_account_id, stripe_request_id, recovery_reason, previous_country, new_country, created_at
)
VALUES ('aaaaaaaa-0000-4000-8000-000000000011', 'smoke-user', 'acct_previous_smoke', 'acct_new_smoke', 'req_smoke', 'account_invalid', NULL, 'NL', 1790000000000);
SELECT id, user_id, previous_account_id, new_account_id, stripe_request_id, recovery_reason, previous_country, new_country, created_at
FROM test.stripe_account_recovery_audit
WHERE id = 'aaaaaaaa-0000-4000-8000-000000000011';
ROLLBACK;

BEGIN;
INSERT INTO main.stripe_account_recovery_audit (
  id, user_id, previous_account_id, new_account_id, stripe_request_id, recovery_reason, previous_country, new_country, created_at
)
VALUES ('aaaaaaaa-0000-4000-8000-000000000012', 'smoke-user', 'acct_previous_smoke', 'acct_new_smoke', 'req_smoke', 'country_mismatch', 'NL', 'DE', 1790000000000);
SELECT id, user_id, previous_account_id, new_account_id, stripe_request_id, recovery_reason, previous_country, new_country, created_at
FROM main.stripe_account_recovery_audit
WHERE id = 'aaaaaaaa-0000-4000-8000-000000000012';
ROLLBACK;

WITH smoke_ids (id) AS (
  VALUES
    ('aaaaaaaa-0000-4000-8000-000000000011'::uuid),
    ('aaaaaaaa-0000-4000-8000-000000000012'::uuid)
)
SELECT 'test' AS schema_name,
       (SELECT count(*) FROM test.stripe_account_recovery_audit WHERE id IN (SELECT id FROM smoke_ids)) AS rows_should_be_zero
UNION ALL
SELECT 'main',
       (SELECT count(*) FROM main.stripe_account_recovery_audit WHERE id IN (SELECT id FROM smoke_ids));
