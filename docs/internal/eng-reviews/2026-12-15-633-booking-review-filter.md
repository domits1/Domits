# Owner Statements booking review filter

Pull request: #4284 — `feat(owner-statements): filter bookings needing review (#633)`
Issue: #633; related issue #4266
Reviewed branch diff: `mounir-owner-statement-review-filter` against `acceptance`

## Scope

This change adds a client-side filter to the Owner Statements booking source table. It allows a host to show only booking candidates that have missing readiness metadata, source blockers or refund information requiring review.

## Behaviour

- The filter is unchecked by default and shows all loaded booking candidates.
- When enabled, records are retained if readiness metadata is missing, one or more source blockers are present, or refund review is required.
- The review count uses the same rule as the filter and includes bookings without readiness metadata.
- The filter changes only table visibility; it does not change the source response, booking eligibility or any accounting calculation.
- The existing pagination control remains available while the filter is active.
- If no loaded bookings need review, the empty state says so; when more pages remain, it explicitly notes that unloaded bookings may still need review.
- Changing owner or reporting period resets the filter to its default state.

## Accessibility and localization

The filter has an explicit label and the booking table section has an accessible name. Filter and empty-state messages are translated into English, Dutch, German and Spanish.

## Tests

- Verifies that blocker-only and refund-only bookings remain visible while a complete booking is hidden.
- Verifies that a booking without readiness metadata remains visible and is included in the review count.
- Verifies that clearing the filter restores all rows and that load-more pagination works while the filter is active.
- Verifies both empty states: all pages loaded and additional pages still available.
- Existing preview, invoice filtering, search and pagination tests remain in place.

## Findings

No P0–P2 findings identified in the scoped review.

## Not in scope

- Changing which bookings are selected as source candidates.
- Automatically resolving or modifying source data.
- Enabling owner-statement calculations or snapshots.
- Filtering invoice records; invoice readiness is displayed separately.
