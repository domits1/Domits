# DSQL runbook: index on unified_message platformMessageId

Runbook for the hand-applied migration `backend/ORM/migrations/20261215_unified_message_platform_id_index.{js,sql}`.

The `.js` file is the migration record; nothing in the repo runs it. The `.sql` file holds the statements.

## What changes

- `unified_message_platform_message_id_idx`: a normal index on `platformMessageId` in `unified_message`. No columns or data change.
- It is used by `findByPlatformMessageId`: for every delivery status that WhatsApp sends, and for every incoming WhatsApp message once `WHATSAPP_GUEST_LINK_ENABLED` is on.
- The unique index from UnifiedMessaging migration 006 starts with `threadId`, so it does not help a lookup by message id alone.
- The new index is not unique: the same message id can already be in two threads, and a unique index would then fail to build.

## Deploy order

It can be applied before or after the merge, because the code works without it. Apply it before `WHATSAPP_GUEST_LINK_ENABLED` goes on.

## Blocks in the `.sql` file, in order

DSQL rules: one DDL statement per transaction in autocommit, never DDL inside `BEGIN`. Run one block at a time, `test` first, then `main`.

1. Column: one row per schema with the name `platformMessageId`. If it shows `platformmessageid`, stop: the index needs the name without quotes. If there is no row for `test`, skip the `test` steps.
2. Indexes that exist now. Keep the result. If one already starts with `platformMessageId`, stop: this migration is not needed.
3. Running jobs: no rows.
4. `test`: create the index and note the `job_id`, then poll `sys.jobs` until `completed`.
5. `main`: the same.
6. Index: one row per schema with `indisunique = f` and `indisvalid = t`. If it is not valid, run the rollback for that schema and start again.
7. `EXPLAIN`: the plan uses `unified_message_platform_message_id_idx`. On a small table a full scan can still be chosen, and that is fine.

## Rollback

Run `20261215_unified_message_platform_id_index_rollback.sql` statement by statement.

## Status

- `test` schema applied: not yet
- `main` schema applied: not yet
