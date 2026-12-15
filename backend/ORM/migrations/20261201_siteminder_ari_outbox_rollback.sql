DROP INDEX IF EXISTS main.siteminder_ari_outbox_stale_idx;

DROP INDEX IF EXISTS main.siteminder_ari_outbox_ready_idx;

DROP TABLE IF EXISTS main.siteminder_ari_outbox;

DROP INDEX IF EXISTS test.siteminder_ari_outbox_stale_idx_test;

DROP INDEX IF EXISTS test.siteminder_ari_outbox_ready_idx_test;

DROP TABLE IF EXISTS test.siteminder_ari_outbox;
