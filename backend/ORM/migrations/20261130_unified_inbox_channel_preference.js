const SCHEMAS = [
  { schema: "test", suffix: "_test" },
  { schema: "main", suffix: "" },
];

export class UnifiedInboxChannelPreference20261130 {
  async up(queryRunner) {
    for (const { schema, suffix } of SCHEMAS) {
      await queryRunner.query(`
        CREATE TABLE IF NOT EXISTS ${schema}.unified_inbox_channel_preference (
            id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
            host_id VARCHAR(255) NOT NULL,
            platform VARCHAR(50) NOT NULL,
            enabled BOOLEAN NOT NULL,
            updated_at BIGINT NOT NULL
        );
      `);
      await queryRunner.query(`
        CREATE UNIQUE INDEX ASYNC IF NOT EXISTS unified_inbox_channel_preference_host_platform_unique${suffix}
        ON ${schema}.unified_inbox_channel_preference (host_id, platform);
      `);
    }
  }

  async down(queryRunner) {
    for (const { schema, suffix } of [...SCHEMAS].reverse()) {
      await queryRunner.query(
        `DROP INDEX IF EXISTS ${schema}.unified_inbox_channel_preference_host_platform_unique${suffix};`
      );
      await queryRunner.query(`DROP TABLE IF EXISTS ${schema}.unified_inbox_channel_preference;`);
    }
  }
}
