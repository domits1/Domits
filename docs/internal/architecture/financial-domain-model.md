# Financial domain model

Status: first accounting-foundation contract. This document describes the domain boundary and validated value objects; it does not define a persisted ledger schema.

Related implementation: #4160  
Parent: #3682  
Next foundation steps: #4161–#4165

## Boundaries

Accounting data is scoped by an accounting organisation, a legal entity and one accounting book. The hierarchy is explicit:

```
Accounting organisation
  └── Legal entity
        ├── Trust / client-money book
        └── Operating-company book

Financial record context
  ├── exact money value (currency + integer minor units)
  ├── typed source reference (system + type + source id + optional event id)
  ├── business dimensions (owner, property, reservation, guest, vendor, agreement, tax jurisdiction, provider)
  ├── source event timestamp (when supplied)
  └── accounting date (when supplied)
```

An organisation groups accounting data for one customer/accounting tenant. A legal entity represents the legally accountable company or entity. An accounting book is a separate set of books owned by exactly one legal entity. The first supported book types are:

- `TRUST`: owner/client money and other funds held for third parties.
- `OPERATING`: the legal entity's own operating activity.

A trust book and an operating book are distinct accounting scopes even where they belong to the same legal entity. A financial record must carry all three identifiers. A record from one book must not be joined to another by matching owner, property or reservation identifiers alone.

## Core concepts

| Concept | Required identity / fields | Meaning and boundary |
|---|---|---|
| Accounting organisation | `id`, `name` | Root accounting-data boundary. It is not assumed to be a Domits host user or Cognito identity. |
| Legal entity | `id`, `organizationId`, `name`, `countryCode` | A legal person/entity inside exactly one organisation. Country code is normalized and shape-checked as two letters; legal/jurisdiction validation remains an operational responsibility. |
| Accounting book | `id`, `organizationId`, `legalEntityId`, `name`, `bookType` | A distinct set of books belonging to one legal entity. Type is TRUST or OPERATING. |
| Financial scope | `organizationId`, `legalEntityId`, `accountingBookId` | Required scope tuple carried by a financial record. All three identifiers must match when two records are related within the same book. |
| Money | `amountMinorUnits`, `currency`, `fractionDigits` | Signed integer minor-unit amount serialized as a decimal string, normalized currency code and the currency fraction digits resolved at construction time. |
| Source reference | `sourceSystem`, `sourceType`, `sourceId`, optional `sourceEventId` | Typed pointer to an operational record or external event. The source remains authoritative for operational details; this pointer does not copy the full booking/payment/invoice. |
| Financial dimensions | nullable IDs for owner, property, reservation, guest, vendor, management agreement, tax jurisdiction and payment provider | Reporting and subledger context. These references do not themselves prove ownership, eligibility or authorization. |
| Record context | scope + source reference + dimensions + optional source event timestamp + optional accounting date | Keeps the source event time separate from the accounting date. It does not choose the revenue-attribution date. |

### Two meanings of “account”

A chart-of-accounts entry is a ledger classification (for example, owner funds payable or management revenue). A bank or trust account is a real-world cash/settlement account. They are separate concepts and must not share one ambiguous identifier or table. The chart of accounts is the responsibility of #4162; bank/trust account configuration and reconciliation are later work.

## Money contract

The domain uses the existing shared `database/money` helper to resolve ISO 4217 currency support and currency fraction digits. `createMoney` accepts only an integer count of minor units (bigint, safe integer number or integer string); it never accepts a major-unit decimal for storage. It returns the amount as a string so values are safe to serialize through JSON, and rejects values outside the signed BIGINT range used by the current database layer.

Examples:

| Input | Domain value |
|---|---|
| EUR 12.34 | `{ amountMinorUnits: "1234", currency: "EUR", fractionDigits: 2 }` |
| JPY 125 | `{ amountMinorUnits: "125", currency: "JPY", fractionDigits: 0 }` |
| BHD 1.234 | `{ amountMinorUnits: "1234", currency: "BHD", fractionDigits: 3 }` |

Signed values are allowed because later accounting adjustments may be negative. The domain contract does not determine whether a particular source or transaction is eligible to create an adjustment. A persisted money snapshot should retain the returned `fractionDigits` so historical amounts are not reinterpreted if runtime currency metadata changes.

## Scope validation

`assertAccountingHierarchy` checks that the legal entity belongs to the supplied organisation and the book belongs to both that organisation and legal entity. `assertFinancialScopeMatches` checks that two records have the exact same organisation, legal entity and book IDs. These checks are pure and do not replace repository-level authorization or database foreign keys.

The scope IDs are opaque non-empty strings. The contract does not assume UUIDs or couple financial organisation IDs to current host/property ownership IDs. Creating an organisation/legal entity/book record in the database, mapping existing hosts to organisations, and adding foreign keys require separate schema and migration design.

## Source traceability and dimensions

Source systems and source types are non-empty strings rather than a closed enum so new channels and providers can be added without changing the domain contract. The source event ID is optional because some operational sources expose only a stable record ID. It is not an idempotency guarantee; posting idempotency belongs to #4163.

Dimensions are explicit nullable references. Unknown dimension names fail validation rather than being silently dropped. The model does not dereference these IDs or assert that a referenced owner/property/vendor belongs to the same organisation; the appropriate repository and authorization boundary must perform those checks when records are persisted.

## Date semantics

`sourceOccurredAtMs` is an optional non-negative UTC epoch-millisecond timestamp representing when the external or operational event happened. `accountingDate` is an optional calendar date (YYYY-MM-DD) representing the date assigned by accounting. Neither is derived from the other. The Owner Statements reporting-period and revenue-attribution rules remain unresolved in #4146.

## What already exists

- `backend/ORM/money/currencyAmount.js` validates supported currency codes, determines currency fraction digits, and parses/formats exact minor units. This domain model reuses it instead of creating another money implementation.
- Owner Statements already has booking source-readiness checks and a calculation helper. Those remain in the property-owner bounded context; this accounting contract does not import their reservation eligibility or calculation rules.
- Existing Booking and Invoice records remain operational/source records. This change does not convert them into a ledger or treat invoice commission as an owner agreement.

## Not in scope

- Journal entries, debit/credit balancing and ledger balances: #4161.
- Chart-of-accounts catalogue and configuration: #4162.
- Posting, reversal, event deduplication and idempotent processing: #4163.
- Trust/owner subledger balances and operations: #4164.
- Authorization, approval policies and persisted audit events: #4165.
- ORM persistence, migrations, organisation provisioning, host-to-organisation mapping, bank accounts, payouts, reconciliation and statement calculation.
- Unapproved Owner Statement policy rules: #4146.

## Failure modes and handling

| Failure | Coverage | Handling | User-visible outcome |
|---|---|---|---|
| Missing or malformed scope identifier | Unit tests | Constructor/validator rejects with TypeError | Caller receives validation failure before persistence. |
| Book or legal entity is attached to another organisation | Unit tests | Hierarchy check rejects with RangeError | Caller must correct the scope; no financial write is performed by this module. |
| Different books are accidentally combined | Unit tests | Scope comparison rejects the mismatch | Caller receives an explicit scope mismatch. |
| Currency is unsupported or amount is not an integer minor-unit value | Unit tests | Existing currency helper and exact integer validation reject it | Caller receives validation failure; no implicit EUR or two-decimal fallback. |
| Source time or accounting date is malformed | Unit tests | Independent date validators reject invalid values | Caller receives validation failure; neither date is silently substituted. |

## Verification gate

- Focused Jest tests are included in `backend/test/finance/domainModel.test.js`.
- Local test execution is not claimed in this environment. GitHub Actions must pass on the PR head before merge.
- No database migrations or runtime integrations are added, so deployment does not require new tables or a backfill.

## Decision record

**Keep the first domain slice persistence-independent.** The current repository does not yet expose an accounting-organisation/legal-entity identity boundary, and the Owner Statements policy remains unapproved. Introducing tables and mapping existing hosts to legal entities now would force assumptions about tenant identity, ownership and legal structure. This commit therefore defines validated contracts and scope checks only; persistence is deferred until the model is reviewed and the authoritative organisation source is agreed.
