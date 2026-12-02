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
