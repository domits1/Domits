const COLUMNS = [
  "commissionable_accommodation_cents BIGINT",
  "commission_rate NUMERIC(5, 4)",
  "commission_amount_cents BIGINT",
];

export class BookingDirectBookingCommission20261208 {
  transaction = false;

  async up(queryRunner) {
    if (queryRunner.isTransactionActive) {
      throw new Error(
        "Aurora DSQL needs one DDL statement per transaction: run this migration in autocommit, with migrationsTransactionMode each or none."
      );
    }
    for (const schema of ["test", "main"]) {
      for (const column of COLUMNS) {
        await queryRunner.query(`ALTER TABLE ${schema}.booking ADD COLUMN IF NOT EXISTS ${column};`);
      }
    }
  }

  async down() {
    throw new Error(
      "The direct booking commission columns hold the fee of website payments and are never dropped. Revert the code instead: the columns can stay."
    );
  }
}
