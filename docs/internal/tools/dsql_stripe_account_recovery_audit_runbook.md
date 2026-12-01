# Stripe account recovery audit table (2026-11-30)

Runbook for `backend/ORM/migrations/20261130_stripe_account_recovery_audit.{js,sql}` and its rollback file.

The JavaScript file records the same DDL for the ORM migration interface. The SQL file is the hand-applied migration used operationally; nothing in this repository automatically applies it.

## Purpose and retention

`stripe_account_recovery_audit` stores one immutable row for every successful legacy Stripe-account replacement:

- `user_id`: authenticated Cognito subject
- `previous_account_id`: the connected account ID that was replaced
- `new_account_id`: the replacement Express account ID
- `stripe_request_id`: Stripe's request ID for the failed account lookup, when returned
- `created_at`: epoch milliseconds when the mapping and audit row were committed

The table is append-only in application code. There is no TTL or scheduled cleanup. Rows are retained for the lifetime of the table unless a separately approved data-retention/archive operation removes them. CloudWatch log retention is not relied on to preserve the account identifiers.

## Prerequisites and apply order

- Apply as the DSQL `admin` user against the same cluster selected by the Lambda's SSM parameters.
- The table must exist in both `test` and `main` before enabling any legacy recovery, either through `STRIPE_LEGACY_ACCOUNT_RECOVERY_USER_IDS` or `STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED=true`. The Lambda code may be deployed while both variables are unset/false, because no recovery write path runs until the host is explicitly allowlisted or the global flag is enabled.
- Run each CREATE TABLE statement separately in autocommit. No indexes are created, so there are no asynchronous index jobs to wait for.
- Do not wrap DDL in `BEGIN`.

## Blocks in the SQL file

1. Pre-flight: expect no row for `stripe_account_recovery_audit` in either schema. If a row exists, compare its columns with the verification query before continuing; do not assume `CREATE TABLE IF NOT EXISTS` reconciles it.
2. Create `test.stripe_account_recovery_audit`, then `main.stripe_account_recovery_audit`, each as a separate DDL statement.
3. Verify the six columns in each schema. `stripe_request_id` is the only nullable column. The primary key is a database-generated UUID.
4. Run both `BEGIN ... ROLLBACK` smoke blocks. Each SELECT should return exactly the inserted old/new account IDs and request metadata.
5. The final zero-row check must show 0 for both schemas.

## Write semantics

The repository updates `stripe_connectedaccounts.account_id` and inserts the audit row inside the same DSQL transaction. If the audit insert fails, the mapping update rolls back. A concurrent retry that finds the same replacement already mapped does not insert a duplicate audit row.

The audit table has no secondary indexes. It is expected to remain a small operational history table; support queries can filter by `user_id`, `previous_account_id` or `new_account_id` without adding another online write path.

## Rollout gate

`STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED` is opt-in and must remain unset or `false` by default. It must not be set to `true` in AWS until Operations has confirmed that the deployed `STRIPE_SECRET_KEY` points to the intended Stripe platform and mode, and Support/Finance has reconciled outstanding balances and obligations for the hosts being recovered. The repository alone cannot verify AWS environment values.

After verification, enable the flag deliberately on the `general-crud-payment-handler` Lambda. Disabling it immediately blocks further automatic replacements; existing mappings and audit rows remain intact.

## Rollback

Only roll back after the service code is no longer deployed or the feature flag is disabled. The rollback drops `main` then `test`; it deletes the audit history, so export and retain those rows first if they are needed for financial reconciliation.

## Status

- `test` schema: Not applied
- `main` schema: Not applied
