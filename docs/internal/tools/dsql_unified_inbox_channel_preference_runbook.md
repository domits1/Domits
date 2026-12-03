# DSQL runbook: unified_inbox_channel_preference

Runbook for the hand-applied migration `backend/ORM/migrations/20261130_unified_inbox_channel_preference.{js,sql}` (messaging preferences).

The `.js` file is the migration record; nothing in the repo runs it. The `.sql` file holds the statements.

## What changes

- `unified_inbox_channel_preference`: one row per host and platform (`DOMITS`, `CHANNEX`, `WHATSAPP`, later `EMAIL` and `SMS`). `enabled` says whether that platform's threads show in the host's Unified Inbox.
- No row means the platform is shown. Existing hosts see no change until they save a choice.
- `unified_inbox_channel_preference_host_platform_unique`: one row per host and platform, so a save can upsert.
- No CHECK on `platform`: the list grows with new channels, the service validates it.
- No foreign keys, as for the other unified tables.

## Deploy order

The table is new and no code reads it yet, so it can be applied before or after the merge. Apply it before the pull request that adds the messaging preferences API is merged.

## Blocks in the `.sql` file, in order

DSQL rules: one DDL statement per transaction in autocommit, never DDL inside `BEGIN`. Run one block at a time, `test` first, then `main`.

1. Pre-flight: the table does not exist yet in either schema, and no index job is running.
2. `test`: `CREATE TABLE`, then `CREATE UNIQUE INDEX ASYNC` (note the `job_id`), then poll `sys.jobs` until `completed`.
3. `main`: the same three statements.
4. Columns: 10 rows, 5 per schema. Every column is `NOT NULL`.
5. Index: one row per schema with `indisunique = t` and `indisvalid = t`.
6. Smoke tests, one `BEGIN ... ROLLBACK` per schema: the repeated `CHANNEX` row reports `INSERT 0 0`, `preferences_should_be_two` = 2 and `channex_should_be_false` = `f`. Then the `ON CONFLICT (host_id, platform) DO UPDATE` row (the statement the API runs) reports `INSERT 0 1`, `preferences_should_still_be_two` = 2 and `whatsapp_should_be_false` = `f`.
7. Final check: every `preferences_should_be_zero` = 0.

## Rollback

Run `20261130_unified_inbox_channel_preference_rollback.sql` statement by statement: the index before its table, `main` before `test`.

## Status

- `test` schema applied: Applied (date: 2026-12-01, by: Achraf)
- `main` schema applied: Applied (date: 2026-12-01, by: Achraf)
