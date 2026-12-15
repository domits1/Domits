# Owner Statements loaded-invoice search

Pull request: pending — `feat(owner-statements): search loaded invoices (#633)`
Issue: #633; related issue #4266
Reviewed branch diff: `mounir-owner-statement-invoice-search` against `mounir-owner-statement-invoice-review-filter`

## Scope

This change adds client-side search to the linked invoice snapshots table. Search applies only to invoice records already loaded in the current Owner Statements preview.

## Behaviour

- Search is case-insensitive and trims surrounding whitespace.
- Matches invoice number, invoice ID, booking ID, property ID, property title and invoice status.
- Search combines with the existing “show only invoices needing review” checkbox.
- A dedicated no-match state is shown when a non-empty search finds no loaded invoices.
- Search resets when the owner or reporting period changes.
- Search does not change invoice source data, readiness counts, booking pagination, CSV export data or accounting interpretation.

## Accounting boundaries

Invoices remain supplemental source records. Search does not make invoice commission authoritative and does not use invoice totals to calculate owner earnings.

## Accessibility and localization

The search input has an explicit accessible label. The invoice section has an accessible name. Search labels, placeholder, scope note and empty state are translated into English, Dutch, German and Spanish.

## Tests

- Verifies case-insensitive matching by invoice number.
- Verifies matching by booking ID and invoice status.
- Verifies non-matching loaded invoices are hidden within the invoice table.
- Existing invoice-readiness and review-filter tests remain in place.

## Findings

No P0–P2 findings identified in the scoped review.

## Not in scope

- Server-side search across unloaded records.
- Searching other financial entities.
- Changing invoice source data, commission rules or accounting policy.
- Calculating revenue, commission, taxes, refunds, owner balances or payouts.
