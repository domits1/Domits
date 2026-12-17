# Owner Statements loaded-booking search

Pull request: #4285 — `feat(owner-statements): search loaded bookings (#633)`
Issue: #633
Reviewed branch diff: `mounir-owner-statement-booking-search` against `acceptance`

## Scope

This change adds client-side search to the Owner Statements booking candidates table. Search applies to the booking records already loaded in the current preview.

## Behaviour

- Search is case-insensitive and trims surrounding whitespace.
- Matches booking ID, property ID, property title, reservation status, booking type or booking source.
- Search combines with the existing “show only bookings needing review” checkbox.
- A dedicated no-match state is shown when a non-empty search finds no loaded records.
- Pagination remains available while searching; loading more records adds them to the searchable set.
- Search resets when the owner or reporting period changes.
- Search does not change the preview response, readiness totals, CSV export data or source selection.

## Accessibility and localization

The search input has an explicit accessible label. The booking candidates section has an accessible name. Search labels, placeholder, scope note and empty state are translated into English, Dutch, German and Spanish.

## Tests

- Verifies case-insensitive matching by property title.
- Verifies matching by booking status and ID.
- Verifies search and the review-only checkbox are applied together.
- Verifies non-matching loaded records are hidden within the booking table.
- Verifies two-booking preview fixtures keep the pagination count consistent with the returned rows.
- Existing review-only filter, preview and pagination tests remain in place.

## Findings

No P0–P2 findings identified in the scoped review.

## Not in scope

- Server-side search across unloaded pages.
- Searching invoice records.
- Changing accounting eligibility or calculations.
- Persisting search preferences.
