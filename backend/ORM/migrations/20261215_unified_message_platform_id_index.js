export class UnifiedMessagePlatformIdIndex20261215 {
  async up(queryRunner) {
    await queryRunner.query(`
      CREATE INDEX ASYNC IF NOT EXISTS unified_message_platform_message_id_idx_test
      ON test.unified_message ("platformMessageId");
    `);

    await queryRunner.query(`
      CREATE INDEX ASYNC IF NOT EXISTS unified_message_platform_message_id_idx
      ON main.unified_message ("platformMessageId");
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(`DROP INDEX IF EXISTS main.unified_message_platform_message_id_idx;`);
    await queryRunner.query(`DROP INDEX IF EXISTS test.unified_message_platform_message_id_idx_test;`);
  }
}
