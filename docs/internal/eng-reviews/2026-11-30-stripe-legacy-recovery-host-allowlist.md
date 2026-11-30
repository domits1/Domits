# Engineering review — Host-scoped legacy Stripe account recovery

Related implementation: PR for `mounir-stripe-recovery-host-allowlist`
Related change: #4074
Reviewed: 30 November 2026

## Problem

The existing Connect Stripe POST flow reads the host's saved `Stripe_Connected_Accounts.account_id` before it decides whether to create an account. When that legacy ID returns the exact `StripePermissionError/account_invalid/403` account-lookup error, the service stops while `STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED` is unset. This is safe globally, but it means an affected host cannot use the Connect Stripe button to create a fresh Express account without an operator having to enable recovery for every host.

The host's saved row can exist even when the current Stripe platform cannot retrieve the referenced account. The frontend's separate Finance endpoints also continue to use that saved mapping until it is replaced.

## Change

Add `STRIPE_LEGACY_ACCOUNT_RECOVERY_USER_IDS`, a comma-separated allowlist of exact authenticated Cognito `sub` values.

Recovery is enabled for a request only when either:
- the authenticated Cognito `sub` exactly matches an entry in `STRIPE_LEGACY_ACCOUNT_RECOVERY_USER_IDS`; or
- the global `STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED` variable is exactly `true`.

The global switch remains for deliberate fleet-wide operations, but the preferred repair for one affected host is the targeted allowlist. Whitespace around entries is ignored; email addresses, partial matches, wildcards and substring matches are not supported. An empty or missing allowlist disables targeted recovery.

## Preserved safety conditions

- Only a failed `account_lookup` with `StripePermissionError`, `account_invalid` and HTTP 403 can enter replacement.
- `resource_missing`, onboarding-link errors, other Stripe errors and all GET/status requests continue to preserve the saved mapping and do not create an account.
- The replacement uses the same deterministic idempotency key derived from the authenticated Cognito subject and previous account ID.
- The replacement account ID is logged before the mapping write.
- The mapping update remains conditional on the same user and previous account ID; the audit row is inserted in the same DSQL transaction.
- If the mapping changed to another account, the service returns a conflict rather than overwriting it.

## Rollout for one host

1. Confirm the deployed Stripe secret on both `general-crud-payment-handler` and `General-Payments-Production-CRUD-fetchHostPayout` points to the intended Stripe platform and mode. An `account_invalid` 403 can also indicate a platform/key mismatch.
2. Apply and verify `stripe_account_recovery_audit` in both `test` and `main` schemas using the recovery audit runbook.
3. Have Finance/Support check whether the previous platform/account has balances, payouts, disputes or other outstanding obligations.
4. Add only the affected host's exact Cognito `sub` to `STRIPE_LEGACY_ACCOUNT_RECOVERY_USER_IDS` on `general-crud-payment-handler`. Leave `STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED` unset or false.
5. Ask the host to click Connect Stripe once. The existing POST flow will create a fresh Express account, atomically replace the saved mapping and insert its audit row, then return an onboarding link.
6. Verify the new ID is the saved mapping and the audit row contains the previous and new IDs. Remove the host's subject from the allowlist after the mapping has been verified. Keep the entry only temporarily if a create outcome is unresolved and needs an idempotent retry.

Do not add a user to the allowlist before the key/platform check and audit migration. Do not leave a host in the allowlist after successful recovery: it would permit another recovery later if that host's new account returns the same error.

## Tests

Added focused service tests verify:
- an exact allowlisted Cognito subject can create a new Express account and replace the old mapping;
- a subject not in the allowlist still receives `STRIPE_ACCOUNT_RECOVERY_DISABLED` and no Stripe account is created;
- the allowlist parser accepts comma-separated values with whitespace.

Existing service/repository/controller tests continue to cover the default-off global switch, exact Stripe error match, stable idempotency key, compare-and-swap mapping write, audit transaction and public error mapping.

## Remaining operational boundary

Repository changes cannot read or change Lambda environment variables, verify the deployed Stripe keys, apply DSQL migrations or confirm financial balances. The new allowlist makes a host-scoped rollout possible; it does not itself configure or deploy that rollout.
