# Owner Statement Snapshot Migration Runbook

Migration: `20261217_owner_statement_snapshot.sql`

## Purpose

Create the empty `owner_statement_snapshot` table in the `test` and `main` schemas. The table stores an immutable copy of an already-created draft payload and its owner, property, period, currency, policy-version and idempotency metadata.

## Run order

1. Confirm no DSQL schema-changing jobs are still running.
2. Execute the statements in the SQL file individually in autocommit mode. Do not wrap the DDL in a transaction.
3. Create the `test` table and indexes first, then wait until both index jobs show `completed`.
4. Create the `main` table and indexes, then wait until both index jobs show `completed`.
5. Check the final `information_schema.columns` query and verify both schemas contain the complete table.

The indexes are asynchronous Aurora DSQL index builds. Do not proceed to deployment while either index is pending or failed.

## Rollback

Only roll back after application code has been reverted. Run `20261217_owner_statement_snapshot_rollback.sql` statement by statement, dropping indexes before tables.

No existing owner, booking, invoice or payment rows are updated by this migration.
