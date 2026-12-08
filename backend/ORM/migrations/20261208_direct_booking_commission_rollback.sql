ALTER TABLE main.booking DROP COLUMN IF EXISTS commission_year;
ALTER TABLE main.booking DROP COLUMN IF EXISTS commission_annual_revenue_cents;
ALTER TABLE main.booking DROP COLUMN IF EXISTS commission_amount_cents;
ALTER TABLE main.booking DROP COLUMN IF EXISTS commission_rate;
ALTER TABLE main.booking DROP COLUMN IF EXISTS commissionable_accommodation_cents;
ALTER TABLE main.booking DROP COLUMN IF EXISTS paid_at;

ALTER TABLE test.booking DROP COLUMN IF EXISTS commission_year;
ALTER TABLE test.booking DROP COLUMN IF EXISTS commission_annual_revenue_cents;
ALTER TABLE test.booking DROP COLUMN IF EXISTS commission_amount_cents;
ALTER TABLE test.booking DROP COLUMN IF EXISTS commission_rate;
ALTER TABLE test.booking DROP COLUMN IF EXISTS commissionable_accommodation_cents;
ALTER TABLE test.booking DROP COLUMN IF EXISTS paid_at;
