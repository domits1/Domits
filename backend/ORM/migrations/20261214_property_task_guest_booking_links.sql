-- Run as the admin user, test schema first, then main, and BEFORE the property-tasks code that reads these
-- columns is deployed: the entity selects them, so every task read fails while they are missing.
-- One statement at a time: Aurora DSQL allows one DDL statement per transaction. The columns are nullable
-- on purpose (DSQL cannot add a column with a default), and an empty value means "not linked".
SELECT table_schema, column_name
FROM information_schema.columns
WHERE table_name = 'property_task'
  AND column_name IN ('guest_id', 'booking_id');

ALTER TABLE test.property_task
    ADD COLUMN IF NOT EXISTS guest_id VARCHAR;

ALTER TABLE test.property_task
    ADD COLUMN IF NOT EXISTS booking_id VARCHAR;

ALTER TABLE main.property_task
    ADD COLUMN IF NOT EXISTS guest_id VARCHAR;

ALTER TABLE main.property_task
    ADD COLUMN IF NOT EXISTS booking_id VARCHAR;

SELECT table_schema, table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_name = 'property_task'
  AND column_name IN ('guest_id', 'booking_id')
ORDER BY table_schema, column_name;
