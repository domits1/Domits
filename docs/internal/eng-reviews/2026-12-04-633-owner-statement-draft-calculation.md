# feat(owner-statements): add deterministic draft calculation engine (#633)

Pull request: #4147
Issue: #633
Reviewed commit: amended PR head
Result: blocking finding fixed

## Findings

- The draft engine imported parseIntegerMinorUnits, but the helper was not exported from ownerStatementCalculations.js. Exported the existing parser so the import resolves and integer minor-unit validation works.

The calculation layer accepts only canonical, pre-classified financial lines and requires an explicitly approved, versioned policy. It does not derive revenue components, refund timing, commissions, expenses, taxes, or period attribution from incomplete booking data. Integer minor-unit arithmetic and deterministic largest-remainder ownership allocation are reused from the existing calculation primitives. Draft output is deeply frozen and includes source references and the policy version.

## Not in scope

- Database persistence and immutable finalized snapshots: the repository has no established owner-statement snapshot entity or migration; this change produces an immutable in-memory draft only.
- HTTP route and frontend integration: source-data preview remains read-only and the policy approval workflow is not yet available.
- Booking-to-line classification, refunds, commissions, taxes, fees, expenses, FX, and opening balances: these require approved policy and authoritative source ledgers.
- Approval, publication, reconciliation, and payouts: separate workflows and accounting controls.
