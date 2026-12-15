# Owner Statements invoice review filter

Pull request: pending — `feat(owner-statements): filter invoices needing review (#633)`
Issue: #633; related issue #4266
Reviewed branch diff: `mounir-owner-statement-invoice-review-filter` against `mounir-owner-statement-invoice-readiness`

## Scope

This change adds a client-side filter to the linked invoice snapshots table. It lets hosts show only invoices with missing snapshot readiness data or without a matching readiness result.

## Architecture

- Ownership, booking and invoice tables share a single `SourceDataTable` renderer for table structure, headers, empty state and optional description/controls/footer. The renderer also owns the repeated row and cell elements; each table supplies only a row key and cell values.
- Booking and invoice rows share a single `SourceAmount` renderer for major-unit and minor-unit amount display.
- The invoice-specific component supplies its columns and row renderer while retaining the existing invoice readiness presentation.
- Sharing this table shell removes repeated JSX and keeps future source tables consistent.

## Behaviour

- The filter is unchecked by default and shows all linked invoice snapshots.
- When enabled, invoice rows remain visible if their readiness record is missing or one or more required snapshot fields are missing/invalid.
- The existing invoice review summary remains based on the full loaded source data.
- A dedicated empty state appears when all loaded invoice snapshots are complete.
- Changing owner or reporting period resets the filter.
- Invoice records remain supplemental source records and are not used to calculate owner earnings or management commission.

## Accessibility and localization

The filter is explicitly labelled and the invoice section has an accessible name. Labels and the empty state are translated into English, Dutch, German and Spanish.

## Tests

- Verifies that an invoice with a missing exact snapshot field remains visible while a complete invoice is hidden.
- Verifies that clearing the filter restores all invoices.
- Verifies the empty state when all invoice snapshots are complete.
- Existing invoice readiness, pagination and preview tests remain in place.

## Findings

No P0–P2 findings identified in the scoped review.

## Not in scope

- Changing invoice source data or snapshot fields.
- Treating invoice commission as authoritative owner commission.
- Calculating revenue, commission, taxes, refunds, owner balances or payouts.
- Persisting filter preferences.
