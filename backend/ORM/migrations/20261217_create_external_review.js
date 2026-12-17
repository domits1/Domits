export class CreateExternalReview20261217 {
  transaction = false;

  async up(queryRunner) {
    if (queryRunner.isTransactionActive) {
      throw new Error("External review DDL requires autocommit. Use migrationsTransactionMode each or none.");
    }

    for (const schema of ["test", "main"]) {
      await queryRunner.query(`
        CREATE TABLE IF NOT EXISTS ${schema}.external_review (
          property_id VARCHAR(255) NOT NULL,
          provider VARCHAR(50) NOT NULL,
          provider_review_id VARCHAR(255) NOT NULL,
          host_id VARCHAR(255) NOT NULL,
          ota_source VARCHAR(50) NOT NULL,
          provider_reservation_id VARCHAR(255),
          provider_booking_id VARCHAR(255),
          provider_channel_id VARCHAR(255),
          booking_id VARCHAR(255),
          guest_id VARCHAR(255),
          guest_name TEXT,
          content TEXT,
          original_score NUMERIC(650, 340),
          original_max_score NUMERIC(650, 340),
          provider_created_at TIMESTAMPTZ,
          provider_updated_at TIMESTAMPTZ,
          is_replied BOOLEAN,
          is_hidden BOOLEAN,
          language VARCHAR(35),
          provider_metadata JSONB,
          PRIMARY KEY (property_id, provider, provider_review_id)
        );
      `);
    }
  }

  // Retain imported data on application rollback.
  async down() {}
}
