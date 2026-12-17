const SCHEMAS = [
  { schema: "test", suffix: "_test" },
  { schema: "main", suffix: "" },
];

export class OwnerStatementSnapshot20261217 {
  async up(queryRunner) {
    for (const { schema, suffix } of SCHEMAS) {
      await queryRunner.query(`
        CREATE TABLE IF NOT EXISTS ${schema}.owner_statement_snapshot (
          id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
          host_id VARCHAR(255) NOT NULL,
          owner_id UUID NOT NULL,
          property_scope TEXT NOT NULL,
          period_start_ms BIGINT NOT NULL,
          period_end_ms BIGINT NOT NULL,
          currency VARCHAR(3) NOT NULL,
          policy_version VARCHAR(100) NOT NULL,
          snapshot_type VARCHAR(50) NOT NULL,
          snapshot_version INTEGER NOT NULL,
          status VARCHAR(20) NOT NULL,
          idempotency_key VARCHAR(255) NOT NULL,
          snapshot_data TEXT NOT NULL,
          generated_at_ms BIGINT NOT NULL,
          created_at BIGINT NOT NULL,
          CONSTRAINT owner_statement_snapshot_period_check${suffix} CHECK (period_end_ms > period_start_ms),
          CONSTRAINT owner_statement_snapshot_version_check${suffix} CHECK (snapshot_version > 0)
        );
      `);
      await queryRunner.query(`
        CREATE UNIQUE INDEX ASYNC IF NOT EXISTS owner_statement_snapshot_host_idempotency_unique${suffix}
        ON ${schema}.owner_statement_snapshot (host_id, idempotency_key);
      `);
      await queryRunner.query(`
        CREATE INDEX ASYNC IF NOT EXISTS owner_statement_snapshot_owner_period_idx${suffix}
        ON ${schema}.owner_statement_snapshot (host_id, owner_id, period_start_ms, id);
      `);
    }
  }

  async down(queryRunner) {
    for (const { schema, suffix } of [...SCHEMAS].reverse()) {
      await queryRunner.query(`DROP INDEX IF EXISTS ${schema}.owner_statement_snapshot_owner_period_idx${suffix};`);
      await queryRunner.query(`DROP INDEX IF EXISTS ${schema}.owner_statement_snapshot_host_idempotency_unique${suffix};`);
      await queryRunner.query(`DROP TABLE IF EXISTS ${schema}.owner_statement_snapshot;`);
    }
  }
}
