# feat(finance): implement double-entry ledger (#4161)

Pull request: #4195
Issue: #4161
Reviewed commit: implementation diff against acceptance
Result: scoped implementation review completed; CI verification is tracked on the pull request

## Architecture

The ledger contract builds on #4160 and reuses its exact-money, source-reference and financial-scope primitives. It adds immutable journal entries and lines plus a pure account-balance projection. No persistence or posting side effects are introduced.

## Review passes

- Architecture: journal entries are scoped to one accounting book. Each entry balances in one explicit currency. Account IDs remain opaque until #4162 defines the chart of accounts. Posting state, reversal and idempotency remain with #4163.
- Code quality: constructors reject unknown journal fields, invalid directions, missing identifiers, non-positive amounts, duplicate line IDs, invalid dates, mixed currencies and unbalanced entries. Returned records and projections are frozen.
- Money safety: amounts are represented in integer minor units. BigInt performs entry totals and account aggregation; output totals are integer strings. No floating-point arithmetic or implicit FX is used.
- Scope safety: every entry in an account-balance projection is revalidated against the requested organisation, legal entity and accounting book. Duplicate entry IDs in one projection are rejected.
- Tests: focused Jest coverage is included for balanced entries, multiple lines, invalid input, exact amounts, mixed currencies, scope isolation and balance aggregation.
- Performance: validation is linear in the number of journal lines. Aggregation uses maps keyed by account and currency, then sorts the result for deterministic output.

## Findings and decisions

No persistence shape or posting state is assumed because those are explicit follow-up responsibilities. Balance values are signed net debit amounts, not natural-side account balances; the chart of accounts will provide the normal-balance classification. One currency per journal entry is an explicit MVP boundary until FX rules are designed.

No blocking issues were identified in this scoped review.

## Failure modes

| Failure | Handling |
|---|---|
| Invalid or missing scope/source/date | Reject before returning an entry |
| Zero or negative line amount | Reject; direction represents debit or credit |
| Duplicate line IDs | Reject within the journal entry |
| Missing debit or credit side | Reject |
| Debit and credit totals differ | Reject exact imbalance |
| Mixed currencies | Reject; no implicit FX |
| Duplicate entry IDs in a balance projection | Reject to prevent accidental double counting in that supplied collection |
| Entry from another accounting book | Reject the scope mismatch |

## Verification gate

- Focused Jest tests are included in backend/test/finance/doubleEntryLedger.test.js.
- Local Jest execution has not been performed in this environment.
- GitHub Actions must pass on the final PR head before merge.
