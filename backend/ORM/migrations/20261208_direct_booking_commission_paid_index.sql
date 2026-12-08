SELECT pg_class.relname AS index_name, pg_index.indisvalid AS is_valid,
       pg_get_indexdef(indexrelid) AS index_definition
FROM pg_index, pg_class
WHERE pg_class.oid = indexrelid
  AND indrelid = 'test.booking'::regclass
  AND pg_class.relname = 'booking_direct_paid_revenue_idx_test';

SELECT pg_class.relname AS index_name, pg_index.indisvalid AS is_valid,
       pg_get_indexdef(indexrelid) AS index_definition
FROM pg_index, pg_class
WHERE pg_class.oid = indexrelid
  AND indrelid = 'main.booking'::regclass
  AND pg_class.relname = 'booking_direct_paid_revenue_idx';

SELECT job_id, status, job_type, object_name, update_time
FROM sys.jobs
WHERE status IN ('submitted', 'processing');

CREATE INDEX ASYNC IF NOT EXISTS booking_direct_paid_revenue_idx_test
ON test.booking (hostid, booking_source, status, paid_at)
INCLUDE (commissionable_accommodation_cents);

CREATE INDEX ASYNC IF NOT EXISTS booking_direct_paid_revenue_idx
ON main.booking (hostid, booking_source, status, paid_at)
INCLUDE (commissionable_accommodation_cents);

SELECT pg_class.relname AS index_name, pg_index.indisvalid AS is_valid,
       pg_get_indexdef(indexrelid) AS index_definition
FROM pg_index, pg_class
WHERE pg_class.oid = indexrelid
  AND indrelid = 'test.booking'::regclass
  AND pg_class.relname = 'booking_direct_paid_revenue_idx_test';

SELECT pg_class.relname AS index_name, pg_index.indisvalid AS is_valid,
       pg_get_indexdef(indexrelid) AS index_definition
FROM pg_index, pg_class
WHERE pg_class.oid = indexrelid
  AND indrelid = 'main.booking'::regclass
  AND pg_class.relname = 'booking_direct_paid_revenue_idx';
