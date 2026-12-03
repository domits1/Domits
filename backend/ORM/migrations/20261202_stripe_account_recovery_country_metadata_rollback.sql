ALTER TABLE main.stripe_account_recovery_audit DROP COLUMN IF EXISTS new_country;
ALTER TABLE main.stripe_account_recovery_audit DROP COLUMN IF EXISTS previous_country;
ALTER TABLE main.stripe_account_recovery_audit DROP COLUMN IF EXISTS recovery_reason;

ALTER TABLE test.stripe_account_recovery_audit DROP COLUMN IF EXISTS new_country;
ALTER TABLE test.stripe_account_recovery_audit DROP COLUMN IF EXISTS previous_country;
ALTER TABLE test.stripe_account_recovery_audit DROP COLUMN IF EXISTS recovery_reason;
