# fix(stripe): allow host-scoped legacy account recovery

Pull request: #4085
Issue: N/A
Reviewed commit: c71b190
Result: no blocking findings

## Findings

No findings.

## What already exists

- `StripeAccountService.createStripeAccount()` already owns the explicit Connect Stripe POST flow and authenticates the caller through Cognito. The change reuses that flow rather than introducing a second endpoint.
- The service already distinguishes the exact legacy lookup failure from `resource_missing` and other Stripe errors. The allowlist only changes the authorization gate after that exact failure.
- The deterministic Stripe idempotency key, conditional old-ID mapping replacement, and transactional audit insert are retained from #4074.
- The global `STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED=true` switch remains an explicit fleet-wide override; the new Cognito-sub allowlist supports the narrower single-host rollout.

## Failure modes

| Failure mode | Test coverage | Handling and user-visible result |
|---|---|---|
| Cognito subject is absent from or not an exact member of the allowlist | Covered by the non-allowlisted-host test | No Stripe create or mapping update; returns `STRIPE_ACCOUNT_RECOVERY_DISABLED` (409). |
| Allowlist contains whitespace or multiple comma-separated subjects | Covered by the allowlisted-host test | Entries are trimmed and exact-matched; the intended host can proceed. |
| Stripe lookup fails with an error other than the exact legacy `account_invalid/403` condition | Existing service tests cover the strict trigger and non-recovery cases | Original Stripe error is propagated; no replacement is created. |
| Stripe account creation succeeds but the database replacement fails or races | Existing repository/service tests from #4074 cover conditional replacement, transactional audit, and retry behavior | The mapping is not blindly overwritten; the operation fails and the pre-update log retains both account IDs for reconciliation. |
| The deployed key targets the wrong Stripe platform or mode | Not verifiable in repository tests; requires Operations verification | The same 403 can be caused by a key/platform mismatch. The runbook blocks allowlisting until both relevant Lambda configurations are checked. |

## Request flow

```text
Host clicks Connect Stripe
          |
          v
Authenticate Cognito subject
          |
          v
Retrieve saved Stripe account
     | success       | exact account_lookup
     v               | StripePermissionError /
Reuse account        | account_invalid / 403
                     v
            Check recovery gate
             /             \
  global flag true       subject in allowlist
             \             /
                     v
             Create Express account
                     |
                     v
       Conditional mapping replacement
         + audit row in same transaction
                     |
                     v
             Return onboarding URL
```

## Not in scope

- Verifying deployed Stripe secrets, applying DSQL migrations, and checking old-account balances are operational actions outside this repository diff. They remain mandatory rollout gates.
- Recovering a host through GET/status or silently replacing accounts during background refresh is intentionally excluded; replacement remains tied to the explicit Connect Stripe POST action.
- Automatically discovering the user's Cognito subject is not added. Operations must obtain the authenticated subject from the authorized identity record and add only that exact value temporarily.

## Decision

No blocking code findings in the reviewed diff. The targeted allowlist is preferable to enabling the global switch for one host. Do not execute the rollout until both payment Lambda Stripe platform/mode configurations are verified, the audit table exists in both DSQL schemas, and Finance/Support have checked outstanding obligations on the previous account. Remove the allowlist entry after the new mapping and audit row are verified.
