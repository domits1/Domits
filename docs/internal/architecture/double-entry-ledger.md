# Double-Entry Ledger

## Purpose

This module defines the journal-entry invariants and a pure account-balance projection on top of the financial domain model in #4160. It is the accounting ledger contract, not a persistence or posting service.

## Model

An accounting organisation contains legal entities. A legal entity owns separate accounting books, including TRUST and OPERATING books. A journal entry belongs to exactly one organisation, legal entity and accounting book.

A journal entry contains:
- A stable entry identifier, source reference, accounting date and description.
- Two or more journal lines.
- Exact debit and credit totals in one currency.

Each journal line contains:
- A stable line identifier.
- An opaque ledger-account identifier.
- A DEBIT or CREDIT direction.
- A positive amount in integer minor units with an explicit ISO currency.
- Optional validated financial dimensions such as owner, property, reservation, vendor or management agreement.

The account identifier refers to a ledger account in the chart of accounts. It is not a bank or trust settlement account. Account existence, code, category and normal-balance classification are defined by #4162.

## Journal invariants

- Every entry has at least two lines and at least one line on each side.
- A line amount is strictly positive. Direction carries the debit/credit meaning; negative lines are not used to represent reversals.
- Every line in one entry has the same currency. An entry cannot balance one currency against another, and the module never performs implicit FX conversion.
- The sum of debit minor units must equal the sum of credit minor units exactly.
- Line IDs are unique within an entry.
- Every entry has one complete financial scope. Trust and operating books cannot be mixed.
- Accounting date is mandatory and validated as a calendar date. Source-event time remains optional and distinct.

All money arithmetic uses BigInt internally and integer strings at the contract boundary. It does not use floating-point arithmetic or assume two decimal places.

## Account balance projection

The calculateLedgerAccountBalances function accepts a collection of journal entries and one required financial scope. Every entry is revalidated and must match that exact scope. Duplicate entry IDs in the supplied collection are rejected.

Results are grouped by ledger account and currency:
- debitMinorUnits: total debits for that account and currency.
- creditMinorUnits: total credits for that account and currency.
- netDebitMinorUnits: debit total minus credit total.

A positive netDebitMinorUnits value is a net debit balance. A negative value is a net credit balance. Zero means the account is balanced for that currency. The projection deliberately does not choose an account's natural balance side; that metadata belongs to the chart of accounts in #4162. Currencies remain separate and are never combined by conversion.

The function calculates balances only from the entries supplied by its caller. It does not determine whether an entry has been persisted or posted. The posting lifecycle and the guarantee that only eligible posted entries are supplied belong to #4163.

## Boundaries and follow-up work

- #4160 provides organisation, legal-entity and book scope, exact money, source references and financial dimensions.
- #4162 owns the chart-of-accounts catalogue, account codes, categories and normal-balance classification.
- #4163 owns posting, reversal, idempotency, persistence and transaction lifecycle.
- #4164 owns trust and owner subledger behaviour.
- #4165 owns financial permissions and persisted audit trails.

This implementation adds no database tables, migrations, API endpoints, payment integrations, FX conversion, payouts, or Owner Statement accounting rules. It is persistence-independent and side-effect free.

## Failure handling

Malformed identifiers, scope, source references, dates, currencies, dimensions or line directions fail validation. Non-positive amounts, duplicate line IDs, one-sided entries, mixed-currency entries and unbalanced totals are rejected before an entry is returned. Cross-scope balance requests and duplicate entry IDs are rejected rather than silently combined.