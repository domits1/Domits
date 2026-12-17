# Owner Statements source preview CSV export review

Pull request: #4279 — `feat(owner-statements): export source preview as CSV (#633)`
Issue: #633; related issue #4266
Reviewed branch diff: `mounir-owner-statement-source-csv` against `acceptance`

## Scope

This change adds a CSV export for the Owner Statements source preview. Before creating the file, the export loads every remaining booking page sequentially, validates each response and combines the complete source data. If a later page fails, the preview criteria change or the page unmounts, no file is downloaded. It exports source records for inspection only; it does not calculate or present a finalized owner statement.

## Export contract

The CSV has stable column names and one row per ownership assignment, booking candidate or linked invoice snapshot. It includes:

- Owner and requested reporting-window context.
- Property identifiers and titles.
- Ownership basis points and effective dates.
- Booking and invoice statuses and source references.
- Original major-unit amounts and exact minor-unit amounts, without rounding or aggregation.
- Source-readiness warnings, refund-review flags and the known source-limitation codes.
- A partial-preview indicator in the stable schema; successful UI exports load all remaining booking pages before serialization.

Timestamps are serialized as UTC ISO 8601 values. The file is emitted with a UTF-8 BOM for spreadsheet compatibility.

## Safety and correctness

- Every cell is quoted and embedded quotes are escaped.
- Formula-like text cells are prefixed to prevent spreadsheet formula execution.
- Source amounts are exported as supplied; the export performs no conversion, rounding, commission calculation or owner allocation.
- The export action loads all remaining booking pages before serialization. It does not create a partial file if any page fails, the owner or reporting period changes, or the page unmounts while a request is in flight.
- Pagination uses offsets rather than a database snapshot. Concurrent booking changes during the scan can affect which records are returned; this limitation should be revisited if a transactionally consistent export is required.
- No payment references, Stripe identifiers or owner contact details are added to the export.

## Tests

- Covers ownership, booking and invoice rows.
- Verifies major-unit and exact minor-unit values remain available, including negative numeric amounts.
- Verifies booking and invoice readiness are marked unavailable when their required fields are missing.
- Asserts the `preview_is_partial` CSV column separately from `refund_review_required`, including a complete export where refund review is still true.
- Verifies source-limitation codes, formula-like property titles and quote escaping.
- Covers malformed payload rejection.
- The page tests verify multi-page loading and de-duplication, malformed limitation metadata on both initial and later pages, duplicate-click suppression, that a later-page failure does not create a partial CSV, and that stale data is not exported after criteria change or page unmount.

## Review follow-up

The review follow-up is addressed on the current branch:

- Restored the `limitationCodesOf` array guard when merging pages and retained the `SourceLimitations` array guard.
- Preserved negative numeric values in numeric CSV columns without applying formula-prefix escaping.
- Added a regression test that distinguishes the partial-preview column from the refund-review flag.
- Prevented repeated export clicks while a download is being prepared and covered the fully loaded-page case.
- Booking and invoice readiness now fail closed as `unavailable` when their required readiness fields are missing.

## Not in scope

- Generating a final owner statement.
- Deciding eligibility, period attribution, commissions, fees, taxes, refunds, expenses, owner balances or payouts.
