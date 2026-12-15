# Owner Statements booking money backfill — review follow-up

Pull request: [#4047](https://github.com/domits1/Domits/pull/4047)  
Issue: [#633](https://github.com/domits1/Domits/issues/633)  
Reviewed branch: `mounir/633-financial-money-backfill-scripts`  
Review date: 2026-12-03

## Scope

Follow-up to reviewer feedback on the three manual booking-money backfill and refund-reconciliation scripts. The scripts remain operational tools: they do not run during deployment, are dry-run by default, and require `--commit` before writing.

## Findings and decisions

| Severity | Confidence | Finding | Decision |
|---|---:|---|---|
| P1 | 10/10 | A Channex booking with no stored currency could be assigned EUR even though the accounting policy says unknown currency must remain flagged. For JPY or another currency this can materially misstate minor units. | Fixed: missing Channex currency is skipped and the booking ID is logged. No EUR inference is made. |
| P2 | 10/10 | The conditional booking update reported success without checking whether the database affected a row. A concurrent update could inflate the reported count. | Fixed: only `affected > 0` is counted as updated; zero-row writes are reported as skipped. |
| P2 | 10/10 | A retrieved Stripe refund could be attached to a different PaymentIntent than the booking's `paymentid`. | Fixed: compare the refund PaymentIntent ID with the booking payment ID before writing, and repeat the payment-ID predicate in the update. |
| P2 | 10/10 | Dry-run candidates were counted as skipped, hiding how many records would be changed. | Fixed: report `wouldUpdate` / `wouldReconcile` separately from committed updates and skipped records. |
| P2 | 10/10 | The write-producing script paths had no focused regression tests. | Fixed: added tests for missing currency, dry-run counts, direct PaymentIntent validation, refund/payment linkage, non-final refund status, and conditional update counts. |

Earlier feedback about `STRIPE_SECRET_KEY` and non-final refund statuses is already addressed in this branch: `fetchStripeSecret` returns the environment value when present, and pending/unrecognized refund statuses are skipped without changing stored refund fields.

## Verification evidence

The following source lines were checked on the updated branch:

- `backend/scripts/lib/bookingMoneyBackfill.js:6-10`: Channex uses the stored currency and returns `null` when it is absent; it no longer substitutes EUR.
- `backend/scripts/lib/bookingMoneyBackfill.js:20-23`: the missing-currency path logs the booking ID and skips the row.
- `backend/scripts/lib/backfillCli.js:35-41`: the update is counted only when `result.affected > 0`; direct booking updates retain their payment-ID guard.
- `backend/scripts/lib/backfillCli.js`: `createStripeClient` centralizes environment-first secret lookup, SSM fallback, missing-secret failure, and Stripe client construction.
- `backend/scripts/lib/backfillCli.js`: `processBackfillRows` runs each row sequentially and consistently counts committed, dry-run, skipped, and failed results.
- `backend/scripts/lib/bookingMoneyBackfill.js:145-155`: the retrieved refund and its PaymentIntent are checked against the booking before reconciliation.
- `backend/scripts/lib/bookingMoneyBackfill.js:189-195`: the refund update repeats both stored refund ID and payment ID predicates and checks affected rows.
- `backend/test/scripts/bookingMoneyBackfill.test.js`: tests cover missing currency, dry-run projections, PaymentIntent validation, refund-to-PaymentIntent matching, non-final statuses, and zero-row refund updates.
- `backend/test/scripts/backfillCli.test.js`: tests cover affected-row counts and the direct payment-ID predicate.

## Four passes

- **Architecture:** keep the manual backfill scripts separate from booking/payment request flows. Share the money-processing rules in `backend/scripts/lib/bookingMoneyBackfill.js`; keep CLI parsing, shared Stripe client creation, guarded booking writes, and sequential result counting in `backfillCli.js`.
- **Code quality:** do not infer missing currency; require Stripe PaymentIntent and refund data to match the booking before overwriting financial fields; distinguish dry-run projections from committed writes.
- **Tests:** cover each guarded write path and cases where an external Stripe result is valid but does not belong to the booking.
- **Performance:** keep processing sequential and bounded by the existing optional `--limit`; do not add unbounded concurrent Stripe requests.

## What already exists

- Dry-run-by-default behavior and explicit `--commit` opt-in.
- Sequential Stripe retrieval and database updates.
- `--limit` for bounded operational batches.
- Conditional booking updates requiring `total_price_minor IS NULL`.
- Direct-booking PaymentIntent validation for EUR, succeeded status, safe integer amount, and matching `amount_received`.
- Environment-first Stripe secret lookup with SSM fallback.
- Refund status mapping that changes data only for succeeded, failed, or canceled refunds.

## Data flow

```text
Booking rows
    |
    +--> Channex / standalone stored amount
    |        |
    |        +--> known source currency? -- no --> skip + log booking ID
    |        |
    |        +--> decimal-safe conversion --> dry-run projection or guarded update
    |
    +--> Direct EUR booking
    |        |
    |        +--> retrieve PaymentIntent --> validate status/currency/amount
    |        +--> match existing amount --> dry-run projection or guarded update
    |
    +--> Stored Stripe refund ID
             |
             +--> retrieve refund --> match refund ID, PaymentIntent ID and currency
             +--> final status only --> dry-run projection or guarded update
```

## Failure modes

| Failure mode | Handling / visibility | Regression coverage |
|---|---|---|
| Channex currency is absent | Skip the booking and log its ID; do not guess EUR | Missing-currency test |
| Stored amount is invalid or unsupported | Skip and log the booking ID and reason | Decimal conversion error path |
| Stripe retrieval fails | Count as an error; do not write | Existing catch path retained |
| PaymentIntent is unpaid, non-EUR, unsafe, or amount-mismatched | Skip; no booking write | Direct PaymentIntent validation tests |
| Refund belongs to another PaymentIntent | Skip before update; SQL also checks the booking payment ID | Refund-linkage test |
| Refund is pending or unknown | Skip without changing status or amount | Non-final-status test |
| Conditional update matches no row | Count as skipped, not updated | Zero-affected-row tests |
| Dry-run is used | Print proposed changes and count them separately; no write call | Dry-run tests |

## Not in scope

- Running any script against test or production data; execution requires a separately reviewed dry-run and explicit operational approval.
- Inventing exchange rates or deriving missing Channex currencies.
- Reconstructing refunds for bookings without a real Stripe refund ID.
- Implementing owner earnings calculations, statement snapshots, approvals, exports, or payouts; those remain separate #633 work.
- Treating the accounting policy proposal as formal Product/Finance approval.

## Validation

- Added `backend/test/scripts/bookingMoneyBackfill.test.js`.
- Added `backend/test/scripts/backfillCli.test.js`, including sequential processing and result-count mapping tests.
- Reused Stripe PaymentIntent/refund and query-builder factories in the money-backfill tests to avoid repeating setup across cases.
- Added coverage that the shared Stripe client uses the configured `STRIPE_SECRET_KEY`.
- Backend CI passed on the updated PR head: 562 suites and 8,462 tests passed; 17 tests skipped and 1 todo.
- AWS Lambda validation passed on the same head.
- Node.js CI (frontend tests and release build) is still running.
- No live Stripe API, SSM parameter, or DSQL environment was accessed by this follow-up.
- Independent second opinion: not performed.

## Checklist

- [x] Reviewer findings corrected or explicitly kept out of scope.
- [x] Regression tests added for money-writing paths.
- [x] Dry-run and conditional-write behavior retained.
- [x] Backend CI validation on the updated PR head.
- [x] AWS Lambda validation on the updated PR head.
- [ ] Node.js frontend tests and release build.
