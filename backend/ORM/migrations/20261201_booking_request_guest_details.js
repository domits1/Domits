const COLUMNS = ["guest_phone VARCHAR(32)", "house_rules_accepted_at BIGINT"];
const COLUMN_NAMES = ["house_rules_accepted_at", "guest_phone"];

export class BookingRequestGuestDetails20261201 {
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
