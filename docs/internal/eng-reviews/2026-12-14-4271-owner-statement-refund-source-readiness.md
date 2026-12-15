# fix(owner-statements): harden refund source readiness

Pull request: #4271  
Issue: #633; related issues #4153 and #4266  
Reviewed branch diff: `mounir-owner-statement-refund-readiness` against `acceptance`  
Reviewed code commit: `a059cdeef38e8f730379e25647c8a56e6cf8df12`

## Scope

Review of the current PR diff: the refund amount classification change in `ownerStatementSourceReadiness.js` and its regression tests. This review was performed after the PR was opened. It does not claim that the review happened before opening.

## Architecture

The change stays inside the existing source-readiness helper. The service continues to fetch and map the booking rows, then passes the raw refund fields to `assessOwnerStatementSourceReadiness`. No new persistence, repository query, API, or accounting calculation is introduced.

```
Booking.refund_requested_amount / refunded_amount (nullable BIGINT)
                    │
                    ▼
Service.getFinancialSourceData
  maps raw fields without calculating refund totals
                    │
                    ▼
assessOwnerStatementSourceReadiness
  ├─ null / absent values ───────────────► no refund review flag
  ├─ valid zero values ─────────────────► no refund review flag
  └─ non-zero / malformed / unknown ────► refundReviewRequired
                    │
                    ▼
dataQuality.sourceReadiness
  calculationEnabled remains false
```

### Decision record: classify zero without floating-point coercion

**Context:** The helper only needs to determine whether a raw refund amount is zero. It must not turn a malformed value into an apparently absent refund or lose a tiny non-zero decimal during number conversion.

**Options considered:**

1. Keep `Number(value)`: rejected because JavaScript number conversion can underflow a decimal such as `1e-999` to zero, and it also coerces non-decimal types.
2. Add a decimal arithmetic dependency: unnecessary for a zero/non-zero classification; no arithmetic or rounding is required here.
3. Validate decimal strings and inspect the coefficient: chosen because it preserves the zero/non-zero distinction without converting the amount to a floating-point number.

**Consequences:** Recognized decimal strings, BigInts and numbers are classified without arithmetic. Malformed strings and unexpected types conservatively require reconciliation. The helper does not establish that a refund is confirmed or financially eligible.

## What already exists

- `Service.getFinancialSourceData` already maps `refund_requested_amount`, `refunded_amount`, `stripe_refund_id` and `refund_status` into the source-readiness input.
- The booking model defines the two amount fields as nullable `BIGINT` values. `refund_requested_amount` is exposed as a string to preserve integer precision.
- The existing preview response already exposes `dataQuality.sourceReadiness`; this change only improves the refund flag's detection.
- The source-data preview already keeps calculations disabled. This PR preserves that boundary.
- The prior source-readiness review's data-flow diagram remains accurate; this change does not move the helper or change its caller.

## Review passes

### Architecture

The helper remains a local classification step after the existing source mapping. It adds no data access, writes, API shape, or dependency edge. The distinction between source readiness and accounting approval remains explicit.

### Code quality

The new decimal pattern is anchored and accepts signed decimal and exponent notation. The implementation trims whitespace, rejects malformed strings conservatively, and checks the coefficient's digits rather than converting it to a JavaScript number. No new package or unrelated refactoring is introduced.

### Tests

Regression coverage is added for:
- Whitespace-only and malformed decimal strings.
- Unexpected non-string types.
- A non-zero decimal string that underflows under JavaScript number conversion.
- Several textual zero representations and numeric/BigInt zero.
- Existing refund identifiers and statuses.
- The invariant that refund review does not change amount/currency readiness or enable calculations.

The focused assertions previously run locally passed. At the reviewed code commit, both `CI - Test Lambda Functions` and `Node.js CI` completed successfully.

### Performance

The work is a constant number of string operations per refund field, linear in the input length. The source fields are backed by integer database columns, so their normal values are bounded; no query, iteration over additional records, or memory-retaining structure is added.

## Findings

No P0–P2 findings identified in the reviewed diff.

No change to the accounting interpretation is approved by this PR. In particular, a refund review flag is a source-data warning, not proof of a confirmed Stripe refund.

## Failure modes

| Failure mode | Test coverage | Handling | User-visible result |
|---|---|---|---|
| A malformed or whitespace-only string reaches the helper | Yes | Flagged for reconciliation rather than treated as zero | `refundReviewRequired: true` in source readiness |
| A tiny non-zero decimal is lost by floating-point conversion | Yes (`1e-999`) | Coefficient is inspected as text; it remains non-zero | `refundReviewRequired: true` |
| An unexpected value type reaches the helper | Yes (boolean) | Conservatively flagged | `refundReviewRequired: true` |
| A true zero is present in a supported representation | Yes (string, number and BigInt) | Remains unflagged | No refund review warning from the amount alone |
| A refund ID or status exists even without an amount | Yes | Existing ID/status checks remain active | `refundReviewRequired: true` |
| Refund data is uncertain but the amount/currency fields are complete | Yes | Refund warning stays separate from amount/currency blockers; calculations remain disabled | The source record remains visible with a refund warning |

The database columns are nullable BIGINT fields, so a blank string is not a normal persisted representation. The existing explicit empty-string-as-absent behavior is retained; if a future adapter can supply empty strings independently of the database schema, that boundary should be revisited.

## Not in scope

- Deciding whether a requested refund is a confirmed accounting adjustment; the preview does not fetch a complete Stripe refund ledger.
- Calculating owner earnings, commissions, fees, taxes, expenses, ownership allocations, balances or payouts.
- Enabling statement calculations or immutable statement generation; #4266 remains blocked on Finance/Product policy approval in #4146.
- Changing the database schema, source queries, API contract or refund lifecycle.

## Verification gate

- Inspected the complete PR diff and the current source, caller, model mapping and related preview tests.
- Changed helper inspected at `backend/functions/property-owners/business/service/ownerStatementSourceReadiness.js`, especially lines 9–21.
- Regression tests inspected at `backend/test/property-owners/ownerStatementSourceReadiness.test.js`, especially lines 24–57.
- Caller and source mapping inspected in `backend/functions/property-owners/business/service/service.js`.
- Booking field types and precision-preserving transformer inspected in `backend/ORM/models/Booking.js`.
- CI passed for the reviewed code commit `a059cde`. The review-note commit itself changes documentation only; its own CI result must be checked separately if workflows rerun.
