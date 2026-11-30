-- Roll back only after the application code and Booking entity no longer reference these fields.
-- Run each statement separately against Aurora DSQL; do not wrap this file in a transaction.

ALTER TABLE main.booking DROP COLUMN IF EXISTS commission_year;
ALTER TABLE main.booking DROP COLUMN IF EXISTS commission_annual_revenue_cents;
ALTER TABLE main.booking DROP COLUMN IF EXISTS commission_amount_cents;
ALTER TABLE main.booking DROP COLUMN IF EXISTS commission_rate;
ALTER TABLE main.booking DROP COLUMN IF EXISTS commissionable_accommodation_cents;

ALTER TABLE test.booking DROP COLUMN IF EXISTS commission_year;
ALTER TABLE test.booking DROP COLUMN IF EXISTS commission_annual_revenue_cents;
ALTER TABLE test.booking DROP COLUMN IF EXISTS commission_amount_cents;
ALTER TABLE test.booking DROP COLUMN IF EXISTS commission_rate;
ALTER TABLE test.booking DROP COLUMN IF EXISTS commissionable_accommodation_cents;
