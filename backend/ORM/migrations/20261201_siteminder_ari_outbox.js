const SCHEMAS = [
  { schema: "test", suffix: "_test" },
  { schema: "main", suffix: "" },
];

export class SiteMinderAriOutbox20261201 {
  async up(queryRunner) {
    for (const { schema, suffix } of SCHEMAS) {
      await queryRunner.query(`
        CREATE TABLE IF NOT EXISTS ${schema}.siteminder_ari_outbox (
            id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
            domitspropertyid VARCHAR(255) NOT NULL,
            datefrom INTEGER NOT NULL,
            dateto INTEGER NOT NULL,
            source VARCHAR(30) NOT NULL,
            status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
            attemptcount INTEGER NOT NULL DEFAULT 0,
            nextattemptat BIGINT NULL,
            failurereason TEXT NULL,
            createdat BIGINT NOT NULL,
            updatedat BIGINT NOT NULL,
            processedat BIGINT NULL
        );
      `);
      await queryRunner.query(`
        CREATE INDEX ASYNC IF NOT EXISTS siteminder_ari_outbox_ready_idx${suffix}
        ON ${schema}.siteminder_ari_outbox (status, domitspropertyid, createdat);
      `);
      await queryRunner.query(`
        CREATE INDEX ASYNC IF NOT EXISTS siteminder_ari_outbox_stale_idx${suffix}
        ON ${schema}.siteminder_ari_outbox (status, updatedat);
      `);
    }
  }

  async down(queryRunner) {
    for (const { schema, suffix } of [...SCHEMAS].reverse()) {
      await queryRunner.query(`DROP INDEX IF EXISTS ${schema}.siteminder_ari_outbox_stale_idx${suffix};`);
      await queryRunner.query(`DROP INDEX IF EXISTS ${schema}.siteminder_ari_outbox_ready_idx${suffix};`);
      await queryRunner.query(`DROP TABLE IF EXISTS ${schema}.siteminder_ari_outbox;`);
    }
  }
}
