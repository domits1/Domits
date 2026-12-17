// Record of the hand-applied migration for the switch-off state per listing on a Channex channel (design note D5 and D7, #506).
// Nothing in the repo runs it; the .sql file and docs/internal/tools/dsql_channel_integration_channel_runbook.md
// hold the statements, the checks and the order. DSQL allows one DDL statement per transaction, so every
// statement below is its own query.
export class ChannelIntegrationChannel20261130 {
  async up(queryRunner) {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS main.channel_integration_channel (
          id VARCHAR(255) PRIMARY KEY,
          "integrationPropertyId" VARCHAR(255) NOT NULL,
          "domitsPropertyId" VARCHAR(255) NOT NULL,
          "hostId" VARCHAR(255) NOT NULL,
          "channexChannelId" VARCHAR(255) NOT NULL,
          "otaCode" VARCHAR(20) NOT NULL,
          status VARCHAR(20) NOT NULL,
          "lastErrorCode" TEXT NULL,
          "disconnectRequestedAt" BIGINT NULL,
          "attemptCount" INTEGER NOT NULL DEFAULT 0,
          "createdAt" BIGINT NOT NULL,
          "updatedAt" BIGINT NOT NULL
      );
    `);

    // An Airbnb channel carries several listings (D5, 2 Dec), so the row is per listing on a channel: a second
    // switch-off of the same listing reuses it, and two at once cannot both start.
    await queryRunner.query(`
      CREATE UNIQUE INDEX ASYNC IF NOT EXISTS channel_integration_channel_channel_listing_unique
      ON main.channel_integration_channel ("channexChannelId", "domitsPropertyId");
    `);

    // The outbox worker holds a listing's rows while one of its channels is DISCONNECTING.
    await queryRunner.query(`
      CREATE INDEX ASYNC IF NOT EXISTS channel_integration_channel_listing_status_idx
      ON main.channel_integration_channel ("domitsPropertyId", status);
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(`
      DROP TABLE IF EXISTS main.channel_integration_channel;
    `);
  }
}
