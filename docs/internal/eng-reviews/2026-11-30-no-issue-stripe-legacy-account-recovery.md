# Engineering review — Recover legacy Stripe account mappings

Pull request: #4074
Issue: No current issue linked; historical context is tracked in #1054
Reviewed revision: 30 November 2026 follow-up on the acceptance-based branch
Result: recovery is now restricted to the exact StripePermissionError / account_invalid / HTTP 403 response. A plain resource_missing remains a support error and cannot trigger account replacement. The audit warning records the authenticated user, previous account ID, replacement account ID, and original lookup error. The 24-hour Stripe idempotency retention boundary and deployed Stripe-mode verification remain explicit release considerations.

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
- The existing row is updated instead of inserting a second row for the same host.
- The GET/status path remains read-only and does not silently replace an account.

## Architecture decision

**Context:** The Stripe account create call and the Domits database update cannot participate in one atomic transaction. A retry can happen after Stripe has created an account but before Domits has stored its ID.

**Options considered:**

1. Generate a new idempotency key for every request. Rejected because every retry could create another connected account.
2. Derive a stable key from the authenticated host and the previous connected-account ID, then conditionally update the mapping. Chosen for this bounded recovery flow.
3. Add a durable recovery-operation table/state machine so the outcome can be reconciled after Stripe expires its idempotency key. Deferred because it requires a schema migration, deployment sequencing, and a separate recovery lifecycle.

**Chosen behavior:**

- Existing mapping + retrievable account → reuse it and issue a fresh link.
- Existing mapping + exact `StripePermissionError/account_invalid/403` → create/reuse one replacement under the stable idempotency key, then compare-and-swap the mapping.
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
     | success              | StripePermissionError / account_invalid / HTTP 403
     |                      | resource_missing / any other error → support error; keep mapping
     v                      v
Create fresh link       Derive stable idempotency key
     |                      |
     |                      v
     |                 Create Express account at Stripe
     |                      |
     |             +--------+---------+
     |             |                  |
     |           409                success
     |             |                  |
     |             v                  v
     |       Return retryable    Conditional DB update:
     |       recovery-in-progress user_id + previous account_id
     |                                |
     |                      +---------+----------+
     |                      |                    |
     |                  updated row       no row updated
     |                      |                    |
     |                      |             Read current mapping
     |                      |              /           \
     |                      |        same new ID     different ID
     |                      |             |               |
     |                      |           success         409 conflict
     +----------------------+-----------------------------+
                            |
                            v
                    Return onboarding link
```

## Failure modes

| Failure | Handling | Test coverage | User-visible result |
|---|---|---|---|
| Saved account is valid | Reuse saved account; create a fresh link | Existing-account service tests | Stripe onboarding or dashboard |
| Saved account returns `resource_missing` | Keep mapping unchanged and return `STRIPE_ACCOUNT_NOT_FOUND` | Service test | Contact Domits support |
| Saved account returns `account_invalid` / 403 | Create replacement with stable idempotency key | Service test | Onboarding link |
| Database update fails after Stripe create | Retry with the same idempotency key while Stripe retains it | Service test verifies stable key | Initial request fails; subsequent retry can reuse the created account |
| Concurrent same-key request is still executing | Return `STRIPE_ACCOUNT_RECOVERY_IN_PROGRESS` (409); retry with the same key | Service + controller tests | Clear retry message |
| Another request already stored the same replacement ID | Conditional update misses; read current row and accept matching ID | Repository + service tests | Continue with onboarding |
| Another operation stored a different account ID | Do not overwrite; return `STRIPE_ACCOUNT_MAPPING_CONFLICT` (409) | Repository + service + controller tests | Ask host to retry/contact support |
| Mapping replacement succeeds | Log the authenticated user ID, previous account ID, replacement account ID, and lookup request context | Service test | Audit trail keeps the old account reference after the mapping changes |
| Stripe has pruned the idempotency key after 24 hours | No automatic reconciliation in this PR | Not automated | Support must reconcile before another recovery attempt |
| Onboarding-link creation fails after mapping update | Saved replacement remains available; next POST can reuse it and request a fresh link | Existing onboarding-link retry coverage | Retry the Connect action |

## Performance

- The normal legacy replacement path performs one conditional database update.
- A second database read occurs only when the conditional update reports that no row was changed.
- Hashing the host and previous account ID is constant-time for these short identifiers.
- No broad scans, polling, or new external service calls are introduced.

## Not in scope

- **Old account funds and history:** replacing the Domits mapping does not move balances, payouts, disputes, or transaction history from the prior Stripe platform. Check outstanding balances and payout obligations before recovery.
- **Stripe platform configuration:** both account-management and Finance code read `STRIPE_SECRET_KEY`, but repository source does not prove that the deployed Lambda environment values point to the same Stripe platform and mode. Verify the actual AWS configuration before rollout; otherwise the Finance Lambda may still reject the replacement account.
- **Durable recovery beyond 24 hours:** a DB-backed recovery operation record and reconciliation process are deferred.
- **Branch and commit history:** the follow-up branch is based directly on `acceptance` and uses a conventional commit. `main` remains the release branch.
- **Historical finance data migration:** no financial records are migrated or rewritten by this code.

## Test status

Regression tests were added for the service, repository, and controller paths described above. GitHub Actions run #2226 completed successfully: 516 suites passed, with 2 skipped; 7,475 tests passed, with 17 skipped and 1 todo. The setup, unit-test, and Lambda-validation jobs all succeeded. The runner reported an existing worker-process cleanup warning, but the job conclusion was success. No live Stripe account or AWS deployment was used as part of this source review.
