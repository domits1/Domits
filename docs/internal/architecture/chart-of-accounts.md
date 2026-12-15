# Chart of Accounts

Status: persistence-independent chart-of-accounts contract.

Related issues: #4162, #4161, #4163  
Parent: #3682

## Purpose and boundary

A chart of accounts defines ledger classifications used by journal lines. It is not a bank account, Stripe connected account, payout destination, or physical trust account.

Each chart belongs to exactly one financial scope:

```
Accounting organisation
  ▼
Legal entity
  ▼
Accounting book (TRUST | OPERATING)
  ▼
Chart of accounts
  ├── account code + name
  ├── account category + normal balance
  └── optional parent account
          ▼
Journal line.accountId
```

A chart cannot span multiple accounting books. Account existence and reference validation are available through the pure domain contract; the journal ledger remains persistence-independent.

## Account contract

Each ledger account contains:

| Field | Meaning |
|---|---|
| `id` | Stable opaque account identifier used by journal lines. |
| `scope` | Complete organisation, legal entity and accounting book tuple. |
| `code` | Human-facing account code. Codes are uppercased, preserve leading zeroes, and are unique within the book. |
| `name` | Required display name. |
| `category` | One of ASSET, LIABILITY, EQUITY, REVENUE or EXPENSE. |
| `normalBalance` | Derived DEBIT or CREDIT side based on category and contra-account flag. |
| `isContraAccount` | Optional boolean; reverses the category's normal side for contra accounts. |
| `parentAccountId` | Optional reference to another account in the same chart. |
| `description` | Optional explanatory text. |

The default normal sides are:

| Category | Normal side |
|---|---|
| ASSET | DEBIT |
| LIABILITY | CREDIT |
| EQUITY | CREDIT |
| REVENUE | CREDIT |
| EXPENSE | DEBIT |

A contra account reverses the default side. The category and normal side are domain metadata; this contract does not prescribe a complete tax, revenue, commission, or trust-account mapping.

## Invariants

- Every account has a non-empty ID, code, name, and complete financial scope.
- Account IDs and normalized account codes are unique within one chart.
- A chart contains accounts from exactly one accounting book.
- A parent reference must resolve to an account in the same chart.
- An account cannot parent itself, and parent relationships cannot contain cycles.
- Returned account and chart structures are immutable.
- Account codes remain strings, so leading zeroes are not lost.
- Unknown account fields and categories are rejected rather than silently ignored.

`assertLedgerAccountsExist` validates that a collection of journal account references exists in a chart and that the caller's financial scope matches the chart. Duplicate account IDs in a journal's line list are allowed; separate journal lines may legitimately target the same account.

## Existing flows reused

- #4160 provides `createFinancialScope` and `assertFinancialScopeMatches`; this module reuses those functions rather than introducing another scope implementation.
- #4161 defines journal lines with an opaque `accountId`; this module now supplies the account catalogue and reference validator for the next posting slice.
- #4163 remains responsible for persisted posting, reversal, idempotency, and transaction lifecycle.

## What is deliberately not included

- Database tables, migrations, seeds, or organisation provisioning. The accounting organisation/legal-entity identity source is not yet established.
- A universal default account catalogue or country-specific statutory chart. Those require an approved accounting/product configuration.
- Bank, trust settlement, Stripe, or payout accounts.
- Journal posting, account balance persistence, permissions, audit events, reconciliation, or external accounting integrations.
- Owner Statement calculation rules; those remain gated by #4146.

## Failure modes

| Failure | Validation / test | Result |
|---|---|---|
| Account is missing an ID, code, name, or supported category | Constructor tests | Rejects before it can enter a chart. |
| Two accounts use the same ID or code | Chart tests, including case-normalized codes | Rejects the chart. |
| Account points to a different book | Scope mismatch test | Rejects the chart. |
| Parent reference is missing or self-referential | Parent tests | Rejects the chart. |
| Parent hierarchy contains a cycle | Cycle regression test | Rejects the chart using iterative traversal. |
| Journal references an unknown account | Reference-validation test | Rejects the reference before posting. |
| Journal references a chart from another book | Scope test | Rejects the reference. |

## Verification gate

- Focused tests are in `backend/test/finance/chartOfAccounts.test.js`.
- The contract introduces no database writes or runtime API changes.
- CI must pass on the final PR head before merge.
