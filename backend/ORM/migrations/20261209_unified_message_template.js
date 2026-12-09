const SCHEMAS = [
  { schema: "test", suffix: "_test" },
  { schema: "main", suffix: "" },
];

export class UnifiedMessageTemplate20261209 {
  async up(queryRunner) {
    for (const { schema, suffix } of SCHEMAS) {
      await queryRunner.query(`
        CREATE TABLE IF NOT EXISTS ${schema}.unified_message_template (
            id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
            host_id VARCHAR(255) NOT NULL,
            title VARCHAR(100) NOT NULL,
            content TEXT NOT NULL,
            created_at BIGINT NOT NULL,
            updated_at BIGINT NOT NULL
        );
      `);
      await queryRunner.query(`
        CREATE INDEX ASYNC IF NOT EXISTS unified_message_template_host_idx${suffix}
        ON ${schema}.unified_message_template (host_id);
      `);
    }
  }

  async down(queryRunner) {
    for (const { schema, suffix } of [...SCHEMAS].reverse()) {
      await queryRunner.query(`DROP INDEX IF EXISTS ${schema}.unified_message_template_host_idx${suffix};`);
      await queryRunner.query(`DROP TABLE IF EXISTS ${schema}.unified_message_template;`);
    }
  }
}
