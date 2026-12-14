# feat(finance): define a scoped chart of accounts (#4162)

Pull request: #TBD  
Issue: #4162  
Reviewed branch: `mounir-chart-of-accounts` against `acceptance`  
Review timing: implementation review before opening the pull request

## Scope

This review covers the pure chart-of-accounts contract, its export, tests and architecture documentation. The issue has no additional acceptance criteria, so the change follows the explicit #4162 ownership recorded in the existing financial-domain and ledger architecture documents: chart-account identity, code, category and normal-balance classification.

## Architecture

A chart is a book-scoped catalogue, not a bank or settlement-account record.

```
Accounting organisation
  ▼
Legal entity
  ▼
Accounting book
  ▼
Chart of accounts
  ├── scoped ledger accounts
  │     ├── code / name / category
  │     ├── normal balance
  │     └── optional parent
  ▼
assertLedgerAccountsExist
  ▼
Journal account references
```

The implementation reuses the financial scope contract from #4160. It has no database, network, or runtime side effects. The next posting layer (#4163) can use `assertLedgerAccountsExist` before persisting a journal entry.

## Decision record: keep the first chart contract persistence-independent

**Context:** The financial foundation deliberately does not yet define an authoritative organisation/legal-entity provisioning source. The existing accounting architecture also separates chart classifications from bank/trust settlement accounts.

**Options considered:**

1. Add chart, account and account-group ORM tables now: rejected because the authoritative accounting tenant/legal-entity mapping and migration ownership are not established in #4160.
2. Seed a universal chart of accounts: rejected because statutory and management-account structures, country-specific mappings and organisation configuration have not been approved.
3. Define a pure scoped catalogue contract first: chosen because it establishes the identity and validation rules without locking the system into an unreviewed persistence or accounting-policy decision.

**Consequences:** Callers can construct and validate a chart in memory, but it is not yet durable or provisioned for a customer. Persistence, versioning and lifecycle rules remain a separate step.

## Review passes

### Architecture

- A chart has exactly one organisation, legal entity and accounting book scope.
- A ledger account is separate from bank, trust-settlement and Stripe accounts.
- The module reuses `createFinancialScope` and `assertFinancialScopeMatches` rather than duplicating scope semantics.
- Account references remain compatible with #4161's opaque `accountId` journal-line contract. Posting-time lookup belongs to #4163.

### Code quality

- Constructors reject unknown fields, missing identifiers, invalid category values, malformed descriptions and incorrect contra flags.
- Shared object, identifier, unknown-field and optional-identifier validators are reused from the financial domain module by both the chart and journal ledger, avoiding duplicated validation code.
- Account codes remain strings, preserve leading zeroes, normalize to uppercase and are unique within the book.
- Normal balance is derived from category; contra accounts reverse the category's normal side. A supplied hydrated `normalBalance` is checked against the derived value during revalidation.
- Account IDs and codes are unique within a chart. Parent references must resolve in that chart, and self-parenting/cycles are rejected.
- Parent-cycle detection is iterative, so deeply nested account trees do not consume the JavaScript call stack.
- Chart and account values are frozen, and chart output order is deterministic.

### Tests

Regression coverage includes all five categories, contra-account polarity, code normalization and leading zeroes, invalid and unknown input, scope mismatch, duplicate IDs/codes, missing/self/cyclic parents, a 2,500-account parent chain, valid journal references, missing references, cross-book lookup and immutable output.

The focused Node assertion script passed in the isolated review harness. The repository Jest suite has not been run locally in a full checkout; GitHub Actions must verify the PR head.

### Performance

- Account construction and duplicate detection are O(n) expected time using maps.
- Parent validation is O(n) expected time using iterative state tracking.
- Deterministic output sorting is O(n log n).
- `assertLedgerAccountsExist` revalidates the supplied chart once and checks references with a Set, O(n + m) expected time for n accounts and m journal references.
- No repository queries or N+1 access are introduced.

## Findings

No P0–P2 findings identified in the scoped implementation review.

The contract intentionally does not seed a statutory or organisation-specific chart. That remains an explicit product/accounting configuration decision, not a hidden default.

## Failure modes

| Failure mode | Test coverage | Handling | User-visible outcome |
|---|---|---|---|
| Account omits or corrupts its ID, code, name or category | Yes | Constructor rejects input | Caller receives validation error before use |
| Account code differs only by letter case | Yes | Code is normalized before uniqueness check | Duplicate is rejected |
| Account points at another book | Yes | Financial scope comparison rejects the chart | Caller must use the matching book |
| Parent is missing or points to itself | Yes | Chart construction rejects the reference | Catalogue is not returned |
| Parent links form a cycle | Yes | Iterative traversal rejects the chart | Catalogue is not returned |
| Hydrated account carries an inconsistent normal side | Yes | Revalidation rejects the value | Corrupt/tampered chart is not accepted |
| Journal references an unknown account | Yes | Reference validator rejects the ID | Caller cannot proceed to posting |
| Journal/chart scope differs | Yes | Reference validator rejects the scope mismatch | Cross-book posting is blocked |

No financial write occurs in these failure paths because this module is a pure domain contract.

## Not in scope

- **Persistence and provisioning:** no authoritative legal-entity/organisation mapping or migration contract is defined by #4160.
- **Standard account seeds:** country-specific statutory accounts and customer-specific numbering need Finance/Product agreement.
- **Posting, reversal and idempotency:** owned by #4163.
- **Trust/owner subledgers:** owned by #4164.
- **Permissions and audit history:** owned by #4165.
- **Bank, Stripe and payout accounts:** separate real-world settlement concepts; they must not be conflated with ledger classifications.
- **Owner Statement calculation policy:** still gated by #4146 and unrelated to this accounting-foundation slice.

## Verification gate

- Source reviewed: `backend/ORM/finance/chartOfAccounts.js` lines 1–209.
- Shared validators reviewed in `backend/ORM/finance/domainModel.js` and reused by `backend/ORM/finance/doubleEntryLedger.js`.
- Tests reviewed: `backend/test/finance/chartOfAccounts.test.js` lines 1–239.
- Package export reviewed: `backend/ORM/package.json` line 18.
- Focused isolated Node assertions passed.
- Repository Jest and CI results must be checked on the actual PR head before merge.
