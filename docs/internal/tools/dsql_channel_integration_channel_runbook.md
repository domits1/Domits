# Switch-off state per listing on a Channex channel: `channel_integration_channel` (2026-11-30)

Runbook for the hand-applied migration `backend/ORM/migrations/20261130_channel_integration_channel.{js,sql}` (design note D5 and D7, #506).

The `.js` file is the migration record; nothing in the repo runs it. The `.sql` file holds the statements, without comments by convention, so the order and the expected results live here.

Connect as in [dsql_booking_columns_runbook.md](./dsql_booking_columns_runbook.md), or use the DSQL query editor. The DSQL rules apply: one DDL statement per transaction in autocommit, never DDL inside `BEGIN`, never DDL and DML together. Run it one block at a time; do not paste the file top to bottom.

`main` only: the integration tables do not exist in the `test` schema (checked on 20 Nov).

## What changes

- A new, empty table `channel_integration_channel`: one row per listing on a Channex channel a host switches off. Columns as in design note D7, quoted camelCase like the other `channel_integration_*` tables. Apply it before the pull request that adds the disconnect route is merged: from then on the outbox worker reads this table on every run for every listing with waiting changes, and the listings route reads it too. Without the table no price or availability change reaches Channex, and the only sign is a "property failed" log line per listing.
- A unique index on `("channexChannelId", "domitsPropertyId")`: one row per listing on a channel. An Airbnb channel carries several listings, so each listing keeps its own state. A second switch-off of the same listing reuses its row, and two at once cannot both start (changed 3 Dec after review of #4130; it was one row per channel).
- An index on `("domitsPropertyId", status)`: the outbox worker asks whether a listing has a channel that is `DISCONNECTING`.

## Blocks in the `.sql` file, in order

1. Pre-flight: the table must not exist yet (no rows). A row means it was already created; skip to block 3 to check it.
2. `CREATE TABLE IF NOT EXISTS main.channel_integration_channel …` (DDL, alone).
3. Check: 12 columns; `lastErrorCode` and `disconnectRequestedAt` are the only ones with `is_nullable = YES`; `attemptCount` is an integer with default 0.
4. `CREATE UNIQUE INDEX ASYNC … channel_integration_channel_channel_listing_unique` (DDL, alone). Note the returned `job_id`.
5. `CREATE INDEX ASYNC … channel_integration_channel_listing_status_idx` (DDL, alone). Note the returned `job_id`.
6. Poll `sys.jobs` until both jobs read `completed`. `failed`: run the rollback and start again.
7. Catalog: three indexes, all `indisvalid = t`: the primary key and the unique index with `indisunique = t`, the listing index with `indisunique = f`.
8. Smoke test (`BEGIN … ROLLBACK`): two listings on the same `channexChannelId`, then the first listing again. The first two `INSERT`s must succeed; the third must fail with a duplicate key error on `channel_integration_channel_channel_listing_unique`; that failure is the pass. `ROLLBACK` ends the aborted transaction.
9. Zero-rows check: `smoke_rows = 0`.

## Rollback

`20261130_channel_integration_channel_rollback.sql`: drops the table with its indexes. Safe while no disconnect has run, because the table is only written by the disconnect route.

## Status

Applied on `main` on Fri 4 Dec 2026, block by block, before #4138 was merged:

- Pre-flight: no table.
- Table created; 12 columns, only `lastErrorCode` and `disconnectRequestedAt` nullable.
- Both index jobs `completed`; catalog: pkey and `channel_integration_channel_channel_listing_unique` unique, `channel_integration_channel_listing_status_idx` not unique, all valid.
- Smoke test: two listings on one channel inserted; the same listing again refused with a duplicate key error on `channel_integration_channel_channel_listing_unique` (the pass); rolled back.
- Zero-rows check: `smoke_rows = 0`.
