SELECT table_schema, column_name, data_type, character_maximum_length, is_nullable, column_default
FROM information_schema.columns
WHERE table_name = 'booking'
  AND table_schema IN ('main', 'test')
  AND column_name IN ('guest_phone', 'house_rules_accepted_at')
ORDER BY table_schema ASC, column_name ASC;

SELECT job_id, status, job_type, object_name, update_time
FROM sys.jobs
WHERE status IN ('submitted', 'processing');

ALTER TABLE test.booking ADD COLUMN IF NOT EXISTS guest_phone VARCHAR(32);

ALTER TABLE test.booking ADD COLUMN IF NOT EXISTS house_rules_accepted_at BIGINT;

SELECT table_schema, column_name, data_type, character_maximum_length, is_nullable, column_default
FROM information_schema.columns
WHERE table_name = 'booking'
  AND table_schema = 'test'
  AND column_name IN ('guest_phone', 'house_rules_accepted_at')
ORDER BY column_name ASC;

SELECT guest_phone, house_rules_accepted_at FROM test.booking LIMIT 1;

ALTER TABLE main.booking ADD COLUMN IF NOT EXISTS guest_phone VARCHAR(32);

ALTER TABLE main.booking ADD COLUMN IF NOT EXISTS house_rules_accepted_at BIGINT;

SELECT table_schema, column_name, data_type, character_maximum_length, is_nullable, column_default
FROM information_schema.columns
WHERE table_name = 'booking'
  AND table_schema = 'main'
  AND column_name IN ('guest_phone', 'house_rules_accepted_at')
ORDER BY column_name ASC;

SELECT guest_phone, house_rules_accepted_at FROM main.booking LIMIT 1;
