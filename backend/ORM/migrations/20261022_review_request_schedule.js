export class ReviewRequestSchedule20261022 {
  transaction = false;

  async up(runner) {
    this.assertAutocommit(runner);
    for (const schema of ["test", "main"]) {
      // DSQL allows one DDL statement per transaction. Existing rows remain NULL.
      await runner.query(`ALTER TABLE ${schema}.property ADD COLUMN IF NOT EXISTS review_requests_enabled BOOLEAN`);
      await runner.query(`ALTER TABLE ${schema}.property ALTER COLUMN review_requests_enabled SET DEFAULT TRUE`);
      await runner.query(`ALTER TABLE ${schema}.property ADD COLUMN IF NOT EXISTS review_request_delay_hours INTEGER`);
      await runner.query(`ALTER TABLE ${schema}.property ALTER COLUMN review_request_delay_hours SET DEFAULT 0`);
    }
  }
  async down(runner) {
    this.assertAutocommit(runner);
    for (const schema of ["test", "main"]) {
      await runner.query(`ALTER TABLE ${schema}.property DROP COLUMN IF EXISTS review_request_delay_hours`);
      await runner.query(`ALTER TABLE ${schema}.property DROP COLUMN IF EXISTS review_requests_enabled`);
    }
  }

  assertAutocommit(runner) {
    if (runner.isTransactionActive) {
      throw new Error("Review scheduling DDL requires autocommit; run with migrationsTransactionMode each or none.");
    }
  }
}
