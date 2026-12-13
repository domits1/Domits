const SCHEMAS = ["test", "main"];

export class StripeAccountRecoveryCountryMetadata20261202 {
  async up(queryRunner) {
    for (const schema of SCHEMAS) {
      await queryRunner.query(
        `ALTER TABLE ${schema}.stripe_account_recovery_audit ADD COLUMN IF NOT EXISTS recovery_reason VARCHAR(64) NOT NULL DEFAULT 'account_invalid';`
      );
      await queryRunner.query(
        `ALTER TABLE ${schema}.stripe_account_recovery_audit ADD COLUMN IF NOT EXISTS previous_country VARCHAR(2) NULL;`
      );
      await queryRunner.query(
        `ALTER TABLE ${schema}.stripe_account_recovery_audit ADD COLUMN IF NOT EXISTS new_country VARCHAR(2) NULL;`
      );
    }
  }

  async down(queryRunner) {
    for (const schema of [...SCHEMAS].reverse()) {
      await queryRunner.query(
        `ALTER TABLE ${schema}.stripe_account_recovery_audit DROP COLUMN IF EXISTS new_country;`
      );
      await queryRunner.query(
        `ALTER TABLE ${schema}.stripe_account_recovery_audit DROP COLUMN IF EXISTS previous_country;`
      );
      await queryRunner.query(
        `ALTER TABLE ${schema}.stripe_account_recovery_audit DROP COLUMN IF EXISTS recovery_reason;`
      );
    }
  }
}
