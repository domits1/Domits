export class DirectBookingCommissionPaidIndex20261208 {
  async up(queryRunner) {
    await queryRunner.query(`
      CREATE INDEX ASYNC IF NOT EXISTS booking_direct_paid_revenue_idx_test
      ON test.booking (hostid, paid_at)
      INCLUDE (booking_source, status, commissionable_accommodation_cents);
    `);
    await queryRunner.query(`
      CREATE INDEX ASYNC IF NOT EXISTS booking_direct_paid_revenue_idx
      ON main.booking (hostid, paid_at)
      INCLUDE (booking_source, status, commissionable_accommodation_cents);
    `);
  }

  async down(queryRunner) {
    await queryRunner.query("DROP INDEX IF EXISTS booking_direct_paid_revenue_idx;");
    await queryRunner.query("DROP INDEX IF EXISTS booking_direct_paid_revenue_idx_test;");
  }
}
