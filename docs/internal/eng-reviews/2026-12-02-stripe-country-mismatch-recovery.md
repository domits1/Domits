# fix(stripe): recover connected accounts with a country mismatch

Pull request: follow-up to #4088
Issue: N/A
Reviewed commit: pending
Result: pending CI and reviewer review

## Findings

The existing #4088 flow correctly creates new Express accounts in the host's company country. It intentionally reuses an existing retrievable connected account, so it did not repair an account created previously in the platform's default country.

For a host whose exact Cognito subject has been temporarily allowlisted, this follow-up compares the country returned by Stripe with the canonical `company_profile.country`. Hosts who are not allowlisted keep the existing account-reuse flow unchanged; their profile is not queried and no replacement is attempted.

## Safeguards

- The replacement runs only from the authenticated Connect Stripe POST action; GET/status requests never replace accounts.
- A missing or invalid company country blocks the POST action and directs the host to Company Settings.
- Unsupported target countries are blocked before `accounts.create`.
- The country comparison and replacement path runs only when the exact host subject is in `STRIPE_LEGACY_ACCOUNT_COUNTRY_MISMATCH_USER_IDS`; the global recovery flag does not authorize this path.
- The replacement request uses a deterministic idempotency key that includes the target country.
- The existing account mapping is replaced conditionally, and the old/new account IDs and country transition are recorded in the same DSQL transaction.
- The audit table records the recovery reason, previous country and new country.
- No funds, payouts, disputes, refunds, chargebacks or transaction history are transferred to the replacement account.

## Request flow

```text
Host clicks Connect Stripe
          |
          v
Retrieve saved Stripe account
          |
          v
Compare Stripe country with company country
          |
     same  |  different
       v   |     v
Reuse      Validate supported country
account    + exact host allowlist
                  |
                  v
          Create replacement account
                  |
                  v
       Conditional mapping + audit transaction
                  |
                  v
           Return onboarding URL
```

## Rollout requirements

- Verify the Stripe platform and mode configured on the deployed payment Lambdas.
- Confirm the host's legal country and the country returned by the existing Stripe account.
- Apply the initial `stripe_account_recovery_audit` table DDL and the additive `20261202_stripe_account_recovery_country_metadata` migration in both `test` and `main`, then verify all nine columns.
- Have Support/Finance reconcile old-account balances, payouts, disputes, refunds and other obligations.
- Add only the exact Cognito subject to `STRIPE_LEGACY_ACCOUNT_COUNTRY_MISMATCH_USER_IDS`.
- Have the host click Connect Stripe once, verify the replacement mapping and audit row, then remove the allowlist entry.

The repository cannot verify AWS configuration, production host data, or balances held by the previous Stripe account. No live Stripe account or AWS environment value was changed by this PR.
