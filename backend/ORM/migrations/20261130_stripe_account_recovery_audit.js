const SCHEMAS = ["test", "main"];

export class StripeAccountRecoveryAudit20261130 {
  async up(queryRunner) {
    for (const schema of SCHEMAS) {
      await queryRunner.query(`
        CREATE TABLE IF NOT EXISTS ${schema}.stripe_account_recovery_audit (
          id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
          user_id VARCHAR(255) NOT NULL,
          previous_account_id VARCHAR(255) NOT NULL,
          new_account_id VARCHAR(255) NOT NULL,
          stripe_request_id VARCHAR(255) NULL,
          recovery_reason VARCHAR(64) NOT NULL DEFAULT 'account_invalid',
          previous_country VARCHAR(2) NULL,
          new_country VARCHAR(2) NULL,
          created_at BIGINT NOT NULL
        );
      `);
    }
  }

  async down(queryRunner) {
    for (const schema of [...SCHEMAS].reverse()) {
      await queryRunner.query(`DROP TABLE IF EXISTS ${schema}.stripe_account_recovery_audit;`);
    }
  }
}
