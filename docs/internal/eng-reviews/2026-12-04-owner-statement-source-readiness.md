# feat(owner-statements): report financial source readiness

Pull request: #4153
Issue: #633; accounting decisions tracked in #4146
Reviewed branch diff: mounir-owner-statement-source-readiness against acceptance

## Architecture

The preview remains a read-only, host-scoped source-data endpoint. A small service helper classifies source completeness after the existing repository reads and mapping; it does not become an accounting domain service.

```
host request
    ▼
existing financial source preview
    ▼
booking + invoice source mapping
    ▼
assessOwnerStatementSourceReadiness
    ├── booking amount/currency blockers
    ├── refund reconciliation flags
    └── supplemental invoice field gaps
    ▼
dataQuality.sourceReadiness (calculationEnabled: false)
```

## What already exists

- `validateFinancialDataQuery` validates the read-only preview query.
- `Service.getFinancialSourceData` already scopes the owner and source queries to the authenticated host.
- `resolveBookingCurrency` applies the documented EUR fallback only to native direct and inquiry bookings.
- Existing missing-currency and missing-minor-unit ID arrays remain unchanged.
- The new helper reuses the already-fetched booking and invoice records; it adds no repository queries.

## Review passes

- Architecture: the helper stays inside the existing source-preview service boundary; no new repository calls or financial writes.
- Code quality: one focused helper owns the readiness checks; existing source mapping and currency resolution are reused.
- Tests: service coverage exercises complete and incomplete booking amounts/currencies, refund review, and partial invoice snapshots.
- Performance: work is linear in the returned page and linked invoice count, with the booking page capped at 500; no N+1 reads are added.

## Findings

No blocking findings identified in the reviewed change. The readiness result deliberately reports source shape only and does not infer statement eligibility.

## Failure modes

| Path | Failure | Test | Handling | User-visible result |
|---|---|---|---|---|
| Booking has no currency | Imported booking lacks stored currency | Service test | Marked incomplete with a blocker | Booking remains visible with its blocker |
| Minor-unit amount is absent or malformed | Legacy amount cannot be safely used as exact minor units | Service test | Marked incomplete; legacy major-unit value is not substituted | Booking remains visible with its blocker |
| Refund fields are present | Historical requested amounts may not represent a confirmed refund | Service test for a requested refund | Flagged for reconciliation; never converted into a statement adjustment | Explicit review flag |
| Invoice snapshot is partial | Historical invoice lacks one or more exact fields | Service test | Missing fields listed; invoice stays supplemental only | Explicit field list |

## Verification gate

- Source inspected: `ownerStatementSourceReadiness.js` lines 1–66; `service.js` source mapping and response path; `financialDataService.test.js` readiness test.
- The readiness check validates a three-letter currency-code shape, not membership in an authoritative ISO currency registry.
- Local Jest execution has not been performed in this environment. CI must verify the branch before merge.

## Not in scope

- Accounting-period attribution and reservation eligibility: still require Finance/Product decisions in #4146.
- Refund ledger reconciliation: the preview does not fetch complete Stripe refund records.
- Commission, taxes, fees, expenses, ownership split calculations, FX, rounding, balances, or payouts: no approved rules and/or authoritative source is available.
- Statement calculation, persistence, approval, publication, export, and owner-facing UI: separate milestones.

## Decision record

Context: the preview needs to show which source records are structurally usable without implying that they are financially eligible.

Options considered:
1. Calculate directly from the preview response: rejected because period, refund, commission, fee, tax, and ownership rules are unresolved.
2. Add a read-only completeness report beside the existing raw records: chosen because it exposes concrete gaps without changing financial meaning.

Consequences: source readiness can guide remediation, but a complete amount/currency pair is not a statement-ready booking and calculations remain disabled.
