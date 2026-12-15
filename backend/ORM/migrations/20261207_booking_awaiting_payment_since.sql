SELECT table_schema, column_name
FROM information_schema.columns
WHERE table_name = 'booking'
  AND table_schema IN ('main', 'test')
  AND column_name = 'awaiting_payment_since'
ORDER BY table_schema ASC;

SELECT job_id, status, job_type, object_name, update_time
FROM sys.jobs
WHERE status IN ('submitted', 'processing');

ALTER TABLE test.booking ADD COLUMN IF NOT EXISTS awaiting_payment_since BIGINT;

ALTER TABLE main.booking ADD COLUMN IF NOT EXISTS awaiting_payment_since BIGINT;

-- Bookings that already wait for payment get the run time as their start, so they have the full
-- 24 hours from the deploy instead of expiring on the first scheduled run.
UPDATE test.booking
SET awaiting_payment_since = (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT
WHERE status = 'Awaiting Payment' AND awaiting_payment_since IS NULL;

UPDATE main.booking
SET awaiting_payment_since = (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT
WHERE status = 'Awaiting Payment' AND awaiting_payment_since IS NULL;

SELECT table_schema, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_name = 'booking'
  AND table_schema IN ('main', 'test')
  AND column_name = 'awaiting_payment_since'
ORDER BY table_schema ASC;

SELECT COUNT(*) FROM main.booking WHERE status = 'Awaiting Payment' AND awaiting_payment_since IS NULL;
