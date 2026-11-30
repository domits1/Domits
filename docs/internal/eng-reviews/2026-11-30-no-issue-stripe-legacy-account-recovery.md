# Engineering review — Recover legacy Stripe account mappings

Pull request: #4074
Issue: No current issue linked; historical context is tracked in #1054
Reviewed revision: 30 November 2026 follow-up on the acceptance-based branch
Result: recovery remains restricted to the exact account_lookup / StripePermissionError / account_invalid / HTTP 403 response; resource_missing remains support-required. Automatic replacement is gated by STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED, which defaults off. The replacement account ID is logged before the mapping write, and the old/new account IDs plus user ID are persisted in an append-only audit row in the same transaction. The 24-hour Stripe idempotency boundary, manual DSQL migration and AWS credential verification remain release gates.

## Scope

Review the legacy Stripe account recovery path in PR #4074 after the observed production response:

- `StripePermissionError`
- `account_invalid`
- HTTP 403
- operation: `account_lookup`

The review covers the POST recovery path, Stripe account creation, database mapping replacement, API error responses, regression tests, and failure handling.

## Findings

### [P2] (confidence: 10/10) Concurrent recovery requests could create duplicate connected accounts or overwrite a newer mapping

**Evidence:** The earlier implementation called `stripe.accounts.create(...)` without an idempotency key and updated the saved account mapping using only the host's user ID. Two requests that read the same old mapping could create separate connected accounts, with the last update winning.

**Decision:** Fixed in this PR update.

- The replacement request uses a deterministic SHA-256-derived Stripe idempotency key based on the authenticated Cognito subject and the previous account ID. The raw identifiers are not sent as the key.
- Replacement-account create parameters are stable across retries: the recovery request omits the optional current Cognito email, so an email change cannot cause Stripe to reject reuse of the key for different parameters. First-time account creation retains the existing email behavior.
- The repository updates the row only when both `user_id` and the expected previous `account_id` still match.
- If the conditional update affects no row, the repository reads the current mapping. It treats the operation as successful only when the mapping already points to the same replacement account.
- If another operation changed the mapping to a different account, the service returns `409 STRIPE_ACCOUNT_MAPPING_CONFLICT` instead of overwriting it.
- A Stripe HTTP 409 caused by the same idempotency key still being in progress is returned as `409 STRIPE_ACCOUNT_RECOVERY_IN_PROGRESS`, so the host can retry after the first request finishes.

**Regression coverage:**
- `stripeAccountService.test.js`: same idempotency key and same create parameters after a database write failure, missing-email legacy recovery, concurrent recovery requests, Stripe's in-progress 409 response, and stale mapping conflict.
- `stripeAccountRepository.test.js`: conditional update predicate, recognition of the same concurrent replacement, and rejection of a different replacement.
- `stripeAccountController.test.js`: both public 409 error codes.

### [P2] (confidence: 10/10) Stripe API v1 idempotency does not guarantee deduplication indefinitely

**Evidence:** Stripe documents that API v1 idempotency keys are retained for at least 24 hours and may be pruned after that. Reusing a pruned key can execute a new request. Stripe also requires the same parameters for a replay.

**Decision:** Documented as a release and operational limitation; not solved by this PR.

The key is deterministic across separate Lambda invocations, but this PR does not persist a recovery operation state or first-attempt timestamp in Domits. If Stripe created the replacement account but the database write failed, an unresolved retry after Stripe has pruned the key could create another account.

For an outcome that remains unknown beyond 24 hours, support must reconcile the Stripe Dashboard, request history, and available webhook events before asking the host to try again. Do not generate a new key or assume the earlier create failed. A durable recovery-operation record with explicit pending/completed state is a separate follow-up if the product needs automatic recovery beyond Stripe's idempotency window.

Stripe references:
- [Idempotent requests](https://docs.stripe.com/api/idempotent_requests)
- [Advanced error handling — idempotency and POST retries](https://docs.stripe.com/error-low-level#idempotency)

## What already exists

- `getExistingStripeAccount(cognitoUserId)` reads the host's saved connected-account mapping.
- `buildStatusForStripeAccount(accountId)` retrieves an existing account and creates a fresh onboarding or login link when that account remains accessible.
- The POST flow reuses a valid saved account. Replacement is triggered only by the exact `StripePermissionError` / `account_invalid` / HTTP `403` combination. A plain `resource_missing` remains `STRIPE_ACCOUNT_NOT_FOUND` with support instructions and never changes the mapping.
- Automatic recovery is disabled unless STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED is exactly true; an unset or false value preserves the mapping and returns STRIPE_ACCOUNT_RECOVERY_DISABLED.
- The existing row is updated instead of inserting a second row for the same host. The old/new account IDs, authenticated user ID, Stripe request ID and timestamp are written to stripe_account_recovery_audit in the same transaction.
- The audit table is append-only in application code and has no TTL or scheduled cleanup. Its rows remain available for the lifetime of the table unless a separately approved archive/retention operation removes them.
- The GET/status path remains read-only and does not silently replace an account.

## Architecture decision

**Context:** The Stripe account create call and the Domits database update cannot participate in one atomic transaction. A retry can happen after Stripe has created an account but before Domits has stored its ID.

**Options considered:**

1. Generate a new idempotency key for every request. Rejected because every retry could create another connected account.
2. Derive a stable key from the authenticated host and the previous connected-account ID, then conditionally update the mapping. Chosen for this bounded recovery flow.
3. Gate recovery with an opt-in Lambda environment variable that defaults off. Chosen because a wrong platform or mode key can produce the same 403 and must not trigger fleet-wide replacement by default.
4. Store every successful old/new account mapping in an append-only audit table in the same transaction. Chosen over relying on CloudWatch logs or a single previous_account_id column, which would be overwritten by a later recovery.
5. Add a durable recovery-operation state machine to reconcile ambiguous Stripe create outcomes after Stripe expires its idempotency key. Deferred because it is a separate recovery lifecycle.

**Chosen behavior:**

- Existing mapping + retrievable account → reuse it and issue a fresh link.
- Existing mapping + exact `StripePermissionError/account_invalid/403` + rollout flag disabled → return `STRIPE_ACCOUNT_RECOVERY_DISABLED`; preserve the old mapping and do not call `accounts.create`.
- Existing mapping + exact `StripePermissionError/account_invalid/403` + rollout flag enabled → create/reuse one replacement under the stable idempotency key, log the new ID immediately, then compare-and-swap the mapping and insert an audit row in the same transaction.
- Existing mapping + `resource_missing` or any other lookup response → preserve the saved mapping and return the existing support/error response; do not create a replacement.
- Same replacement already stored → treat the concurrent update as success.
- A different mapping is now stored → return a conflict; do not overwrite it.
- No existing mapping → preserve the existing first-time account creation path.
- A same-key create still in progress at Stripe → return a retryable 409.

**Consequences accepted:** This protects concurrent and repeated attempts while Stripe retains the idempotency key. It is not a durable exactly-once guarantee beyond Stripe's retention window.

## Request and write flow

```text
Host clicks Connect Stripe
          |
          v
Read saved host mapping
          |
          v
Retrieve saved Stripe account
    | valid                | resource_missing / other error
    |                      v
    |               Preserve mapping; support error
    v
Create fresh link
    |
    +-----------------------------------------------+
                                                    |
       exact account_lookup / account_invalid / 403 |
                                                    v
                                  Check STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED
                                       | false                 | true
                                       v                       v
                               Preserve mapping;       Derive stable idempotency key
                               support error                   |
                                                               v
                                                     Create Express account
                                                               |
                                                               v
                                                     Log user + old/new IDs
                                                               |
                                                               v
                                                     Conditional DB transaction:
                                                     update mapping + audit row
                                                               |
                                                   +-----------+-----------+
                                                   |                       |
                                              committed                conflict
                                                   |                       |
                                                   v                       v
                                            Create onboarding      Return 409; no
                                            link / return 202      mapping overwrite
```

## Failure modes

| Failure | Handling | Test coverage | User-visible result |
|---|---|---|---|
| Saved account is valid | Reuse saved account; create a fresh link | Existing-account service tests | Stripe onboarding or dashboard |
| Saved account returns `resource_missing` | Keep mapping unchanged and return `STRIPE_ACCOUNT_NOT_FOUND` | Service test | Contact Domits support |
| Saved account returns `account_invalid` / 403 while the rollout flag is off | Preserve mapping; return `STRIPE_ACCOUNT_RECOVERY_DISABLED` | Service + controller tests | Contact Domits support; no replacement is created |
| Saved account returns `account_invalid` / 403 while the rollout flag is on | Create replacement with stable idempotency key; log the new ID before the mapping write | Service test | Onboarding link |
| Database update fails after Stripe create | Retry with the same idempotency key while Stripe retains it | Service test verifies stable key | Initial request fails; subsequent retry can reuse the created account |
| Concurrent same-key request is still executing | Return `STRIPE_ACCOUNT_RECOVERY_IN_PROGRESS` (409); retry with the same key | Service + controller tests | Clear retry message |
| Another request already stored the same replacement ID | Conditional update misses; read current row and accept matching ID | Repository + service tests | Continue with onboarding |
| Another operation stored a different account ID | Do not overwrite; return `STRIPE_ACCOUNT_MAPPING_CONFLICT` (409) | Repository + service + controller tests | Ask host to retry/contact support |
| Mapping replacement succeeds | Update mapping and insert an append-only audit row in one transaction; emit the account IDs before the write | Repository + service tests | Old/new IDs remain stored in stripe_account_recovery_audit for the table's lifetime |
| Stripe has pruned the idempotency key after 24 hours | No automatic reconciliation in this PR | Not automated | Support must reconcile before another recovery attempt |
| Onboarding-link creation fails after mapping update | Saved replacement remains available; next POST can reuse it and request a fresh link | Existing onboarding-link retry coverage | Retry the Connect action |

## Performance

- The normal replacement path performs one conditional mapping update and one audit insert inside the same DSQL transaction.
- A second database read occurs only when the conditional update reports that no row was changed.
- The package-local retry wrapper repeats the transaction up to three times only for DSQL serialization conflicts (`40001` / `OC001`); other errors propagate.
- Hashing the host and previous account ID is constant-time for these short identifiers.
- No broad scans, polling, or new external service calls are introduced.

## Not in scope

- **Old account funds and history:** replacing the Domits mapping does not move balances, payouts, disputes, or transaction history from the prior Stripe platform. Check outstanding balances and payout obligations before recovery.
- **Stripe platform configuration:** both account-management and Finance code read `STRIPE_SECRET_KEY`, but repository source does not prove that the deployed Lambda environment values point to the same Stripe platform and mode. Keep `STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED` unset/false until Operations verifies the deployed AWS key mode/platform and Support/Finance checks old-account balances for the hosts being recovered.
- **Audit retention:** the new audit table is append-only and has no TTL or automated cleanup. Rows remain while the table exists; any archive or deletion must be a separately approved operation and must retain the financial reconciliation record.
- **Durable recovery beyond 24 hours:** a DB-backed recovery-operation state machine and reconciliation process are deferred.
- **Branch and commit history:** the follow-up branch is based directly on `acceptance` and uses a conventional commit. `main` remains the release branch.
- **Historical finance data migration:** no financial records are migrated or rewritten by this code.

## Test status

Regression tests cover the default-off rollout gate, enabled recovery, pre-write ID logging, atomic mapping-plus-audit persistence, idempotent concurrent retries, controller error mapping and migration/entity consistency. The new tests have not yet run on this updated revision; fresh GitHub Actions results are required before merge. The DSQL audit-table migration is not applied. No live Stripe account or AWS deployment was used as part of this source review.
