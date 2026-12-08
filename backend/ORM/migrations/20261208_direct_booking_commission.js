export class DirectBookingCommission20261208 {
  async up(queryRunner) {
    const statements = [
      "ALTER TABLE test.booking ADD COLUMN IF NOT EXISTS paid_at BIGINT;",
      "ALTER TABLE test.booking ADD COLUMN IF NOT EXISTS commissionable_accommodation_cents BIGINT;",
      "ALTER TABLE test.booking ADD COLUMN IF NOT EXISTS commission_rate NUMERIC(5, 4);",
      "ALTER TABLE test.booking ADD COLUMN IF NOT EXISTS commission_amount_cents BIGINT;",
      "ALTER TABLE test.booking ADD COLUMN IF NOT EXISTS commission_annual_revenue_cents BIGINT;",
      "ALTER TABLE test.booking ADD COLUMN IF NOT EXISTS commission_year INTEGER;",
      "ALTER TABLE main.booking ADD COLUMN IF NOT EXISTS paid_at BIGINT;",
      "ALTER TABLE main.booking ADD COLUMN IF NOT EXISTS commissionable_accommodation_cents BIGINT;",
      "ALTER TABLE main.booking ADD COLUMN IF NOT EXISTS commission_rate NUMERIC(5, 4);",
      "ALTER TABLE main.booking ADD COLUMN IF NOT EXISTS commission_amount_cents BIGINT;",
      "ALTER TABLE main.booking ADD COLUMN IF NOT EXISTS commission_annual_revenue_cents BIGINT;",
      "ALTER TABLE main.booking ADD COLUMN IF NOT EXISTS commission_year INTEGER;",
    ];

    for (const statement of statements) {
      await queryRunner.query(statement);
    }
  }

  async down(queryRunner) {
    const statements = [
      "ALTER TABLE main.booking DROP COLUMN IF EXISTS commission_year;",
      "ALTER TABLE main.booking DROP COLUMN IF EXISTS commission_annual_revenue_cents;",
      "ALTER TABLE main.booking DROP COLUMN IF EXISTS commission_amount_cents;",
      "ALTER TABLE main.booking DROP COLUMN IF EXISTS commission_rate;",
      "ALTER TABLE main.booking DROP COLUMN IF EXISTS commissionable_accommodation_cents;",
      "ALTER TABLE main.booking DROP COLUMN IF EXISTS paid_at;",
      "ALTER TABLE test.booking DROP COLUMN IF EXISTS commission_year;",
      "ALTER TABLE test.booking DROP COLUMN IF EXISTS commission_annual_revenue_cents;",
      "ALTER TABLE test.booking DROP COLUMN IF EXISTS commission_amount_cents;",
      "ALTER TABLE test.booking DROP COLUMN IF EXISTS commission_rate;",
      "ALTER TABLE test.booking DROP COLUMN IF EXISTS commissionable_accommodation_cents;",
      "ALTER TABLE test.booking DROP COLUMN IF EXISTS paid_at;",
    ];

    for (const statement of statements) {
      await queryRunner.query(statement);
    }
  }
}
