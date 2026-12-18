# Owner Statement Snapshot Persistence

Pull request: Owner Statements snapshot persistence foundation
Issue: #4266

## Scope

This change adds an append-only persistence boundary for an already-created owner-statement draft. It stores the owner and selected property scope, half-open reporting period, currency, policy version, status, generated timestamp, source references and calculated payload.

The repository requires an existing owner under the requesting host and verifies that every selected property is linked to that owner during the reporting period. A host-scoped idempotency key prevents duplicate snapshots from retries. Reusing the same key with a different payload returns a conflict.

## Guardrails

- The repository accepts only the existing `owner-statement-draft` shape and draft status.
- It does not derive lines from booking or invoice records.
- It does not classify revenue, refunds, commissions, fees, expenses, taxes, ownership splits or balances.
- It does not add a generation API, approval flow, publishing action, or payout behavior.
- It exposes insert and host-scoped read methods only; there is no update or delete method.
- It stores a full serialized copy so later source-data changes do not rewrite the saved snapshot.

## Tests

- Entity metadata and main/test migration parity.
- Shared ORM table registration.
- Owner and property tenant scoping.
- Reporting-period property scope.
- Idempotent retry and key-reuse conflict.
- Host-scoped snapshot retrieval.
- Invalid snapshot rejection.
