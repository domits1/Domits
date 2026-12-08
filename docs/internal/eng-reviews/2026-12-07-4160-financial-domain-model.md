# feat(finance): define the financial domain model (#4160)

Pull request: #4166
Issue: #4160
Reviewed commit: initial implementation diff against acceptance
Result: no blocking findings identified in this scoped domain-contract review

## Architecture

The module is persistence-independent and sits in the shared ORM package at `backend/ORM/finance/domainModel.js`. It reuses the established currency metadata helper and does not import property-owner services.

```
Accounting organisation
    ▼
Legal entity
    ▼
Accounting book (TRUST | OPERATING)
    ▼
Financial scope tuple
    ├── source reference
    ├── financial dimensions
    ├── money values (currency + minor units)
    └── source time / accounting date
```

A financial record must carry an organisation, legal entity and book scope. Trust and operating books are different scopes even when attached to the same legal entity.

## What already exists

- `backend/ORM/money/currencyAmount.js` validates ISO currency codes and resolves currency fraction digits. Reused directly.
- Owner Statement calculation primitives already use exact integer minor units and stay inside the property-owner bounded context.
- Operational Booking and Invoice records remain sources, not accounting ledger records.

## Review passes

- Architecture: the model defines organisation → legal entity → book hierarchy, distinguishes trust from operating scope, and separates financial source references from operational records. Persistence and host-to-organisation mapping are deferred because the repository does not yet establish an authoritative accounting-organisation identity.
- Code quality: constructors normalize names/currency/country code, require opaque non-empty IDs, reject unknown dimension fields, serialize bigint amounts as integer strings, and validate signed BIGINT bounds. Scope checks are explicit and side-effect free.
- Tests: focused coverage is included for valid/invalid identity, legal-entity and book scope mismatches, trust/operating books, currency precision (EUR/JPY/BHD), integer minor-unit validation, source references, dimensions, and date semantics.
- Performance: validators operate on the small supplied objects only. Currency fraction digits are cached per supported code in-process; no queries, I/O, or collection scans are introduced.

## Findings

No blocking findings identified in this scoped review. The domain contract intentionally does not claim that a dimension ID is authorized or belongs to the accounting organisation; repositories and authorization boundaries must verify that before persistence.

## Failure modes

| Path | Failure | Test | Handling |
|---|---|---|---|
| Identity/scope construction | Missing, blank or mismatched organization/legal-entity/book IDs | Yes | Rejects before persistence |
| Money construction | Unsupported currency, unsafe/non-integer amount or BIGINT overflow | Yes | Rejects; no fallback or rounding |
| Source/dimension construction | Missing source identity or unsupported dimension property | Yes | Rejects rather than dropping fields |
| Date context | Invalid epoch or impossible calendar date | Yes | Rejects; source time and accounting date remain independent |

No persistence or financial side effects exist in this module.

## Not in scope

- Persistence, ORM entities, migrations or organisation provisioning: requires an agreed authoritative legal-entity and tenant source.
- Ledger, chart of accounts, transaction posting, subledgers, permissions/audit: #4161–#4165.
- Owner Statement accounting policy and calculations beyond the already merged pure calculation helper: #4146 remains open.
- Bank account configuration, reconciliation, settlement, payouts and external event ingestion.

## Verification gate

The focused Jest test is included. Local Jest has not been executed in this environment; CI must pass on the final PR head before merge.
