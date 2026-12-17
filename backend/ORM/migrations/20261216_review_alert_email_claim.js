export class ReviewAlertEmailClaim20261216 {
  transaction = false;

  async up(queryRunner) {
    this.assertAutocommit(queryRunner);
    // Existing rows remain NULL: they may already have sent email under the old combined claim.
    // Only the new application explicitly inserts pending=true, preventing replay
    // of legacy emails without a data backfill or a migration cutoff clock.
    for (const schema of ["test", "main"]) {
      await queryRunner.query(`ALTER TABLE ${schema}.review_alert ADD COLUMN IF NOT EXISTS email_pending BOOLEAN;`);
    }
  }

  async down(queryRunner) {
    this.assertAutocommit(queryRunner);
    for (const schema of ["main", "test"]) {
      await queryRunner.query(`ALTER TABLE ${schema}.review_alert DROP COLUMN IF EXISTS email_pending;`);
    }
  }

  assertAutocommit(queryRunner) {
    if (queryRunner.isTransactionActive) {
      throw new Error("Review alert email claim DDL requires autocommit; run with migrationsTransactionMode each or none.");
    }
  }
}
