-- 2026-12-02 Stripe recovery audit country metadata upgrade (schemas: test, main)
-- Apply after 20261130_stripe_account_recovery_audit.sql.
-- Run every ALTER statement separately in autocommit. Do not wrap in a transaction.
-- This is safe whether the original table has six columns or already has the new metadata.

ALTER TABLE test.stripe_account_recovery_audit
  ADD COLUMN IF NOT EXISTS recovery_reason VARCHAR(64) NOT NULL DEFAULT 'account_invalid';

ALTER TABLE test.stripe_account_recovery_audit
  ADD COLUMN IF NOT EXISTS previous_country VARCHAR(2) NULL;

ALTER TABLE test.stripe_account_recovery_audit
  ADD COLUMN IF NOT EXISTS new_country VARCHAR(2) NULL;

ALTER TABLE main.stripe_account_recovery_audit
  ADD COLUMN IF NOT EXISTS recovery_reason VARCHAR(64) NOT NULL DEFAULT 'account_invalid';

ALTER TABLE main.stripe_account_recovery_audit
  ADD COLUMN IF NOT EXISTS previous_country VARCHAR(2) NULL;

ALTER TABLE main.stripe_account_recovery_audit
  ADD COLUMN IF NOT EXISTS new_country VARCHAR(2) NULL;

SELECT table_schema, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema IN ('main', 'test')
  AND table_name = 'stripe_account_recovery_audit'
ORDER BY table_schema ASC, column_name ASC;

BEGIN;
INSERT INTO test.stripe_account_recovery_audit (
  id, user_id, previous_account_id, new_account_id, stripe_request_id, recovery_reason, previous_country, new_country, created_at
)
VALUES ('aaaaaaaa-0000-4000-8000-000000000013', 'smoke-user', 'acct_previous_country_smoke', 'acct_new_country_smoke', NULL, 'country_mismatch', 'NL', 'DE', 1790000000000);
SELECT id, user_id, previous_account_id, new_account_id, stripe_request_id, recovery_reason, previous_country, new_country, created_at
FROM test.stripe_account_recovery_audit
WHERE id = 'aaaaaaaa-0000-4000-8000-000000000013';
ROLLBACK;

BEGIN;
INSERT INTO main.stripe_account_recovery_audit (
  id, user_id, previous_account_id, new_account_id, stripe_request_id, recovery_reason, previous_country, new_country, created_at
)
VALUES ('aaaaaaaa-0000-4000-8000-000000000014', 'smoke-user', 'acct_previous_country_smoke', 'acct_new_country_smoke', NULL, 'country_mismatch', 'NL', 'DE', 1790000000000);
SELECT id, user_id, previous_account_id, new_account_id, stripe_request_id, recovery_reason, previous_country, new_country, created_at
FROM main.stripe_account_recovery_audit
WHERE id = 'aaaaaaaa-0000-4000-8000-000000000014';
ROLLBACK;

WITH smoke_ids (id) AS (
  VALUES
    ('aaaaaaaa-0000-4000-8000-000000000013'::uuid),
    ('aaaaaaaa-0000-4000-8000-000000000014'::uuid)
)
SELECT 'test' AS schema_name,
       (SELECT count(*) FROM test.stripe_account_recovery_audit WHERE id IN (SELECT id FROM smoke_ids)) AS rows_should_be_zero
UNION ALL
SELECT 'main',
       (SELECT count(*) FROM main.stripe_account_recovery_audit WHERE id IN (SELECT id FROM smoke_ids));
