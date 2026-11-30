# Engineering review: Direct Booking commission revisions

Date: 2026-11-30

## Scope

Follow-up review of the annual commission-tier implementation for Standalone Site bookings. This review addresses the previously raised payment-acceptance race, refund behavior leaking into marketplace bookings, migration rollback evidence, and tier-boundary behavior.

## Findings and decisions

### 1. Concurrent inquiry acceptance could leave the accepted booking without its winning PaymentIntent

**Finding:** Two host requests could create PaymentIntents before either request completed the conditional inquiry transition. Previously, both requests could overwrite `booking.paymentid`. The request that lost the inquiry transition could then clear the winning request's payment ID during cleanup.

**Change:** `StripeRepository.updatePaymentId` now claims the booking payment ID only when the current value is NULL or the `FAILED: ` placeholder. It returns whether the conditional update affected a row. `PaymentService.create` treats an explicit failed claim as a competing attempt, cancels its own PaymentIntent, and performs the existing ID-matched cleanup. The losing cleanup cannot clear the winner's ID.

**Coverage:** Repository tests cover successful and unsuccessful conditional claims. Payment service tests cover cancellation and cleanup when another attempt already owns the booking.

### 2. Transfer reversal was applied to marketplace refunds

**Finding:** The shared refund helper always sent `reverse_transfer: true` and `refund_application_fee: true`, changing refund behavior for marketplace bookings.

**Change:** Those Stripe parameters are now added only when the cancelled booking has `booking_source === STANDALONE_SITE`. Marketplace refunds keep the existing request shape.

**Coverage:** Refund tests assert the normal marketplace request omits both parameters and a Standalone Site refund includes both. The existing refund test covers a partial amount; the test suite also needs the full-refund path to remain green.

### 3. Migration rollback artifact was missing

**Finding:** The migration class had a `down` method, but reviewers could not find a manual SQL rollback script.

**Change:** Added `backend/ORM/migrations/20261110_direct_booking_commission_rollback.sql` and linked it from the DSQL runbook. The runbook requires reverting and deploying the code/entity mapping before dropping columns.

### 4. Concurrent accepts can evaluate the same annual revenue snapshot

**Finding:** The tier calculation includes paid booking revenue plus the current booking. Two different inquiries accepted before either becomes Paid can both calculate against the same prior paid revenue.

**Decision:** This behavior is now explicitly documented in the runbook as a Finance/Product decision. The current implementation does not reserve projected revenue for Awaiting Payment bookings. Do not describe this as solved by the payment-ID claim; that claim only prevents two PaymentIntents from owning the same booking.

## Verification and release gates

- Automated regression tests were added for the conditional payment-ID claim, duplicate payment cleanup, and refund option scoping.
- GitHub Actions and SonarCloud results must be checked on the final PR head before merge.
- Real Stripe test-mode verification has not been performed by this review. Before release, use a test-mode Standalone Site host to confirm the PaymentIntent total, connected-account destination, application fee, partial refund, and full refund. Also verify a marketplace refund retains its prior behavior.
- Apply the five nullable columns to both `test.booking` and `main.booking` before deploying the updated Booking entity or Lambda code. Follow the DSQL runbook and wait for schema jobs to complete.

## Rollback

Deploy code that no longer reads or writes the commission fields first. Only then run the manual rollback SQL. Leaving nullable unused columns in place is safer than dropping them while any deployed Lambda still maps them.
