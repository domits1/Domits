const COLUMNS = [
  "commissionable_accommodation_cents BIGINT",
  "commission_rate NUMERIC(5, 4)",
  "commission_amount_cents BIGINT",
];
const COLUMN_NAMES = ["commission_amount_cents", "commission_rate", "commissionable_accommodation_cents"];

export class BookingDirectBookingCommission20261208 {
  async up(queryRunner) {
    for (const schema of ["test", "main"]) {
      for (const column of COLUMNS) {
        await queryRunner.query(`ALTER TABLE ${schema}.booking ADD COLUMN IF NOT EXISTS ${column};`);
      }
    }
  }

  async down(queryRunner) {
    for (const schema of ["main", "test"]) {
      for (const columnName of COLUMN_NAMES) {
        await queryRunner.query(`ALTER TABLE ${schema}.booking DROP COLUMN IF EXISTS ${columnName};`);
      }
    }
  }
}
