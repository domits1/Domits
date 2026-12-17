SELECT table_schema, column_name, data_type, numeric_precision, numeric_scale, is_nullable, column_default
FROM information_schema.columns
WHERE table_name = 'booking'
  AND table_schema IN ('main', 'test')
  AND column_name IN ('commissionable_accommodation_cents', 'commission_rate', 'commission_amount_cents')
ORDER BY table_schema ASC, column_name ASC;

ALTER TABLE test.booking ADD COLUMN IF NOT EXISTS commissionable_accommodation_cents BIGINT;

ALTER TABLE test.booking ADD COLUMN IF NOT EXISTS commission_rate NUMERIC(5, 4);

ALTER TABLE test.booking ADD COLUMN IF NOT EXISTS commission_amount_cents BIGINT;

SELECT commissionable_accommodation_cents, commission_rate, commission_amount_cents FROM test.booking LIMIT 1;

ALTER TABLE main.booking ADD COLUMN IF NOT EXISTS commissionable_accommodation_cents BIGINT;

ALTER TABLE main.booking ADD COLUMN IF NOT EXISTS commission_rate NUMERIC(5, 4);

ALTER TABLE main.booking ADD COLUMN IF NOT EXISTS commission_amount_cents BIGINT;

SELECT commissionable_accommodation_cents, commission_rate, commission_amount_cents FROM main.booking LIMIT 1;

SELECT table_schema, column_name, data_type, numeric_precision, numeric_scale, is_nullable, column_default
FROM information_schema.columns
WHERE table_name = 'booking'
  AND table_schema IN ('main', 'test')
  AND column_name IN ('commissionable_accommodation_cents', 'commission_rate', 'commission_amount_cents')
ORDER BY table_schema ASC, column_name ASC;
