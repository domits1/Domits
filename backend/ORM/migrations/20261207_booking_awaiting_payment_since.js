export class BookingAwaitingPaymentSince20261207 {
  async up(queryRunner) {
    await queryRunner.query(`
      ALTER TABLE test.booking
      ADD COLUMN IF NOT EXISTS awaiting_payment_since BIGINT;
    `);

    await queryRunner.query(`
      ALTER TABLE main.booking
      ADD COLUMN IF NOT EXISTS awaiting_payment_since BIGINT;
    `);

    const now = Date.now();
    await queryRunner.query(`
      UPDATE test.booking
      SET awaiting_payment_since = ${now}
      WHERE status = 'Awaiting Payment' AND awaiting_payment_since IS NULL;
    `);

    await queryRunner.query(`
      UPDATE main.booking
      SET awaiting_payment_since = ${now}
      WHERE status = 'Awaiting Payment' AND awaiting_payment_since IS NULL;
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(`
      ALTER TABLE main.booking
      DROP COLUMN IF EXISTS awaiting_payment_since;
    `);

    await queryRunner.query(`
      ALTER TABLE test.booking
      DROP COLUMN IF EXISTS awaiting_payment_since;
    `);
  }
}
