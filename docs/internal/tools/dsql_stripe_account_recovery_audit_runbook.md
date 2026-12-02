# Stripe account recovery audit table (2026-11-30)

Runbook for the initial `20261130_stripe_account_recovery_audit.{js,sql}` creation and the additive `20261202_stripe_account_recovery_country_metadata.{js,sql}` migration.

The JavaScript file records the same DDL for the ORM migration interface. The SQL file is the hand-applied migration used operationally; nothing in this repository automatically applies it.

## Purpose and retention

`stripe_account_recovery_audit` stores one immutable row for every successful legacy Stripe-account replacement:

- `user_id`: authenticated Cognito subject
- `previous_account_id`: the connected account ID that was replaced
- `new_account_id`: the replacement Express account ID
- `stripe_request_id`: Stripe's request ID for an `account_invalid` lookup failure, when returned; null for a country-mismatch replacement
- `recovery_reason`: `account_invalid` or `country_mismatch` (existing rows receive `account_invalid` when the additive migration is applied)
- `previous_country`: previous Stripe account country for country-mismatch recovery, if known
- `new_country`: country assigned to the replacement Express account
- `created_at`: epoch milliseconds when the mapping and audit row were committed

The table is append-only in application code. There is no TTL or scheduled cleanup. Rows are retained for the lifetime of the table unless a separately approved data-retention/archive operation removes them. CloudWatch log retention is not relied on to preserve the account identifiers.

## Prerequisites and apply order

- Apply as the DSQL `admin` user against the same cluster selected by the Lambda's SSM parameters.
- The table and all nine audit columns must exist in both `test` and `main` before enabling legacy recovery or country-mismatch recovery. The existing `STRIPE_LEGACY_ACCOUNT_RECOVERY_USER_IDS` and `STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED=true` settings authorize only the `account_invalid` path. Country-mismatch recovery has a separate `STRIPE_LEGACY_ACCOUNT_COUNTRY_MISMATCH_USER_IDS` allowlist. Apply the initial create SQL first, then the additive `20261202_stripe_account_recovery_country_metadata.sql` upgrade in both schemas. The upgrade is safe for a table created with either the original six columns or the current nine-column definition. The Lambda code may be deployed while all recovery variables are unset/false, because no replacement path runs until the relevant host is explicitly allowlisted or the global account-invalid flag is enabled.
- Run each CREATE TABLE statement separately in autocommit. No indexes are created, so there are no asynchronous index jobs to wait for.
- Do not wrap DDL in `BEGIN`.

## Blocks in the SQL file

1. Pre-flight: expect no row for `stripe_account_recovery_audit` in either schema. If a row exists, compare its columns with the verification query before continuing; do not assume `CREATE TABLE IF NOT EXISTS` reconciles it.
2. Create `test.stripe_account_recovery_audit`, then `main.stripe_account_recovery_audit`, each as a separate DDL statement.
3. Run the additive country-metadata migration against `test` and `main`, each ALTER as a separate autocommit DDL statement. It adds `recovery_reason` with an `account_invalid` default for existing rows, plus nullable `previous_country` and `new_country` columns. It is idempotent and can also be run after the current nine-column create statement.
4. Verify all nine columns in each schema. `stripe_request_id`, `previous_country` and `new_country` are nullable; the primary key is a database-generated UUID.
5. Run both `BEGIN ... ROLLBACK` smoke blocks. Each SELECT should return exactly the inserted old/new account IDs, recovery reason, countries and request metadata.
6. The final zero-row check must show 0 for both schemas.

## Write semantics

The repository updates `stripe_connectedaccounts.account_id` and inserts the audit row inside the same DSQL transaction. If the audit insert fails, the mapping update rolls back. A concurrent retry that finds the same replacement already mapped does not insert a duplicate audit row.

The audit row records both the legacy `account_invalid` recovery and an explicitly allowlisted country-mismatch replacement. For the latter, `stripe_request_id` is null and `recovery_reason`, `previous_country` and `new_country` identify why the mapping changed.

The audit table has no secondary indexes. It is expected to remain a small operational history table; support queries can filter by `user_id`, `previous_account_id` or `new_account_id` without adding another online write path.

## Country-mismatch recovery

A Stripe connected account's country is fixed at creation. When Operations temporarily allowlists a host, the Connect Stripe POST flow compares the host's saved `company_profile.country` with the country returned by Stripe for the mapped account. Without that explicit allowlist, the existing account-reuse flow is unchanged.

The normal existing-account flow remains unchanged for hosts who are not on the recovery allowlist: their saved account is reused, and no company-country lookup or replacement is performed. A country comparison is performed only after Operations has explicitly allowlisted the exact host subject.

A replacement is allowed only when all of the following are true:

- The host's company country is present, canonical and in the supported self-serve payout regions.
- Operations has verified the exact current and target countries.
- The authenticated Cognito subject is temporarily present in `STRIPE_LEGACY_ACCOUNT_COUNTRY_MISMATCH_USER_IDS`. Neither `STRIPE_LEGACY_ACCOUNT_RECOVERY_USER_IDS` nor the fleet-wide `STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED` switch authorizes country-mismatch replacement.
- Support/Finance has confirmed the previous account's available and pending balances, payouts, disputes, refunds and other obligations.

The host must explicitly click **Connect Stripe** after Operations has added the exact Cognito subject. If the country differs, the replacement is created with the company's country, then the saved mapping and audit record are updated in one DSQL transaction. The new account uses a country-specific idempotency key. A host who is not allowlisted continues through the existing account-reuse flow; no comparison or replacement is performed. The existing account-invalid allowlist and global account-invalid recovery switch do not authorize country-mismatch replacement.

**A replacement does not transfer funds, payouts, disputes, refunds, chargebacks or transaction history.** Do not allowlist or replace an account until Support/Finance has confirmed that outstanding obligations on the old account have been reconciled.

## Rollout gate

`STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED` is opt-in and must remain unset or `false` by default. It authorizes only the strict `account_invalid` recovery path. Country-mismatch recovery always requires the separate host-scoped `STRIPE_LEGACY_ACCOUNT_COUNTRY_MISMATCH_USER_IDS` allowlist. Neither path should be enabled in AWS until Operations has confirmed that the deployed `STRIPE_SECRET_KEY` points to the intended Stripe platform and mode, the audit schema is present in both environments, and Support/Finance has reconciled outstanding balances and obligations for the affected host. The repository alone cannot verify AWS environment values.

After verification, add only the exact Cognito subject to `STRIPE_LEGACY_ACCOUNT_COUNTRY_MISMATCH_USER_IDS` on the `general-crud-payment-handler` Lambda. The host must initiate Connect Stripe once. Verify the new Stripe account country, saved mapping and audit row, then remove the subject from the country-mismatch allowlist. Removing the subject immediately blocks further country-mismatch replacements; existing mappings and audit rows remain intact.

## Rollback

Only roll back after the service code is no longer deployed or the feature flags are disabled. The additive metadata rollback drops only `new_country`, `previous_country` and `recovery_reason`; use it only if the previous code is running and no country-mismatch recovery audit data must be retained. The original table rollback drops `main` then `test` and deletes the entire audit history, so export and retain those rows first if they are needed for financial reconciliation.

## Status

- `test` schema: Not applied
- `main` schema: Not applied
- Country metadata upgrade: Not applied in either schema
