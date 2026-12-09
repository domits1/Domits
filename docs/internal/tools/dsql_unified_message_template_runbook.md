# DSQL runbook: unified_message_template

Runbook for the hand-applied migration `backend/ORM/migrations/20261209_unified_message_template.{js,sql}` (message templates, #2260).

The `.js` file is the migration record; nothing in the repo runs it. The `.sql` file holds the statements.

## What changes

- `unified_message_template`: one row per saved message template of a host, with a `title` (at most 100 characters) and the `content`.
- `unified_message_template_host_idx`: the only read is "the templates of one host".
- Titles are not unique per host: a duplicate title does no harm. The API limits the number of templates per host and the length of the content.
- No CHECKs and no foreign keys, as for the other unified tables.

## Deploy order

The table is new and no code reads it yet, so it can be applied before or after the merge. Apply it before the pull request that adds the templates API is merged.

## Blocks in the `.sql` file, in order

DSQL rules: one DDL statement per transaction in autocommit, never DDL inside `BEGIN`. Run one block at a time, `test` first, then `main`.

1. Pre-flight: the table does not exist yet in either schema, and no index job is running.
2. `test`: `CREATE TABLE`, then `CREATE INDEX ASYNC` (note the `job_id`), then poll `sys.jobs` until `completed`.
3. `main`: the same three statements.
4. Columns: 12 rows, 6 per schema. Every column is `NOT NULL`; `title` has length 100.
5. Index: one row per schema with `indisunique = f` and `indisvalid = t`.
6. Smoke tests, one `BEGIN ... ROLLBACK` per schema: two templates with the same title for one host, `templates_should_be_two` = 2.
7. Final check: every `templates_should_be_zero` = 0.

## Rollback

Run `20261209_unified_message_template_rollback.sql` statement by statement: the index before its table, `main` before `test`.

## Status

- `test` schema applied: Not applied (date: , by: )
- `main` schema applied: Not applied (date: , by: )
