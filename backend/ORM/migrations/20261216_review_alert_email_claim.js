export class ReviewAlertEmailClaim20261216 {
  async up(queryRunner) {
    // Existing rows may already have sent email under the old combined claim.
    // Only the new application explicitly inserts pending=true, preventing replay
    // of legacy emails without a data backfill or a migration cutoff clock.
    for (const schema of ["test", "main"]) {
      await queryRunner.query(`ALTER TABLE ${schema}.review_alert ADD COLUMN IF NOT EXISTS email_pending BOOLEAN NOT NULL DEFAULT FALSE;`);
    }
  }

  async down(queryRunner) {
    for (const schema of ["main", "test"]) {
      await queryRunner.query(`ALTER TABLE ${schema}.review_alert DROP COLUMN IF EXISTS email_pending;`);
    }
  }
}
