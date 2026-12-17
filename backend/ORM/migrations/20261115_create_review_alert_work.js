export class CreateReviewAlertWork20261115 {
  transaction = false;

  async up(runner) {
    this.assertAutocommit(runner);
    for (const schema of ["main", "test"]) {
      await runner.query(`CREATE TABLE IF NOT EXISTS ${schema}.review_alert_work (
        id VARCHAR(255) PRIMARY KEY, payload TEXT NOT NULL, due_at BIGINT, version INTEGER NOT NULL DEFAULT 0)`);
      const asyncIndex = runner.connection?.options?.host?.includes(".dsql.") ? "ASYNC " : "";
      const result = await runner.query(`CREATE INDEX ${asyncIndex}IF NOT EXISTS review_alert_work_due ON ${schema}.review_alert_work (due_at, id)`);
      if (!asyncIndex) continue;
      const jobId = result?.[0]?.job_id;
      if (jobId) {
        await runner.query("CALL sys.wait_for_job($1)", [jobId]);
      }
      const [index] = await runner.query(`
        SELECT i.indisvalid FROM pg_catalog.pg_index i
        JOIN pg_catalog.pg_class c ON c.oid = i.indexrelid
        WHERE i.indrelid = $1::regclass AND c.relname = 'review_alert_work_due'`,
        [`${schema}.review_alert_work`]);
      if (index?.indisvalid !== true) {
        throw new Error(`Review alert work index is not valid in ${schema}; check the DSQL index job before retrying.`);
      }
    }
  }
  async down(runner) {
    this.assertAutocommit(runner);
    for (const schema of ["test", "main"]) await runner.query(`DROP TABLE IF EXISTS ${schema}.review_alert_work`);
  }

  assertAutocommit(runner) {
    if (runner.isTransactionActive) {
      throw new Error("Review alert work DDL requires autocommit; run with migrationsTransactionMode each or none.");
    }
  }
}
