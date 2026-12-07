# feat(bookings): Expired status for a reserved booking that is not paid in time (#4011)

Pull request: #<number>
Issue: #4011
Reviewed commit: ac583a48c
Result: no blocking findings

## Findings

No findings.

A scheduled EventBridge event (`source: "aws.events"`, `detail-type: "Scheduled Event"`, no `httpMethod`) runs the expiry in the existing bookings Lambda (`index.js`). An API request that copies those fields still goes to the normal routes, which `bookingExpiry.routing.test.js` covers. The run cancels the open Stripe payment first and leaves the booking alone when the payment succeeded or is processing. The status change is conditional (`status = 'Awaiting Payment'`), and the channel availability change is queued in the same transaction only when that update hit one row, so a booking that was paid in the meantime is never expired. Manual late-payment bookings (`latepayment = true`) are skipped.

## Deploy order

1. Run `backend/ORM/migrations/20261207_booking_awaiting_payment_since.sql` before the code deploys. Every booking read selects all columns, so the column must exist first. Existing Awaiting Payment bookings get 24 hours from the migration.
2. Add an EventBridge rule `rate(15 minutes)` that targets `General-Bookings-CRUD-Bookings-develop`. Without it nothing expires.

## Not in scope

- Telling the guest or host by email that a booking expired.
- A different hold time per property; the hold is 24 hours for every booking.
