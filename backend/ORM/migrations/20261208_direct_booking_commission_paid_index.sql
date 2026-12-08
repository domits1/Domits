SELECT index_name, table_schema, table_name
FROM information_schema.statistics
WHERE table_schema IN ('main', 'test')
  AND table_name = 'booking'
  AND index_name IN (
    'booking_direct_paid_revenue_idx',
    'booking_direct_paid_revenue_idx_test'
  )
ORDER BY table_schema, index_name;

SELECT job_id, status, job_type, object_name, update_time
FROM sys.jobs
WHERE status IN ('submitted', 'processing');

CREATE INDEX ASYNC IF NOT EXISTS booking_direct_paid_revenue_idx_test
ON test.booking (hostid, paid_at)
INCLUDE (booking_source, status, commissionable_accommodation_cents);

CREATE INDEX ASYNC IF NOT EXISTS booking_direct_paid_revenue_idx
ON main.booking (hostid, paid_at)
INCLUDE (booking_source, status, commissionable_accommodation_cents);

SELECT index_name, table_schema, table_name
FROM information_schema.statistics
WHERE table_schema IN ('main', 'test')
  AND table_name = 'booking'
  AND index_name IN (
    'booking_direct_paid_revenue_idx',
    'booking_direct_paid_revenue_idx_test'
  )
ORDER BY table_schema, index_name;
