# feat(bookings): Expired status for a reserved booking that is not paid in time (#4011)

Pull request: #4196
Issue: #4011
Reviewed commit: ac583a48c
Result: no blocking findings in the eng-review; 4 blocking in the PR reviews, all fixed

## Findings

The eng-review found nothing. A scheduled EventBridge event (`source: "aws.events"`, `detail-type: "Scheduled Event"`, no `httpMethod`) runs the expiry in the existing bookings Lambda (`index.js`). An API request that copies those fields still goes to the normal routes, which `bookingExpiry.routing.test.js` covers. The run cancels the open Stripe payment first and leaves the booking alone when the payment succeeded or is processing. Manual late-payment bookings (`latepayment = true`) are skipped.

The PR review found these:

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 | priceLabsService.js:426 | `_mapBookingStatus` did not know Expired, so PriceLabs kept the nights booked | Fixed: Expired maps to `canceled` |
| P1 | hostCalendarHelpers.js:34 | `BOOKING_EXCLUDED_STATUSES` did not have Expired, so the host calendar kept the nights booked | Fixed: added `expired` |
| P1 | reservationRepository.js `expireAwaitingPaymentBooking`, `markBookingPaidWithOutbox` | A guest retrying payment during the run gets a new payment id after the run read the old one. The booking expires, the new payment stays open, and paying it turned Expired into Paid while the nights were already free | Fixed: the expiry update also matches the payment id it checked; `markBookingPaidWithOutbox` never changes Expired; `confirmPayment` does not confirm a payment on an Expired booking and logs it as needing a refund |
| P3 | migration, deploy order | A request accepted between the migration and the deploy keeps `awaiting_payment_since` empty and falls back to `createdat`, so it can expire at once | Fixed in the deploy order: run the backfill again after the deploy, before the schedule is added |
| P3 | guest dashboard | An expired request disappears from the guest dashboard without telling the guest | Accepted, follow-up |
| P3 | this record | Pull request number missing | Fixed |
| P1 | stripeRepository.js `updatePaymentId` | The payment retry checks the status, then writes the new payment id later. If the run expires the booking in between, the booking gets a new open payment the guest can pay, with no booking and only a log line | Fixed: the claim also needs status Awaiting Payment, so it fails and `paymentService` cancels the new payment |
| P3 | reservationRepository.js `findOverdueAwaitingPaymentBookings` | The run always read the oldest 100, so bookings that stay (payment processing, expiring failed) could block newer ones | Fixed: the run reads pages by (createdat, id) until a page is not full |
| P3 | bookingService.js `expireOverdueBookings` | Expiry did not call the PriceLabs notifier like create and cancel, so PriceLabs saw the freed nights only at its next sync | Fixed: an expired booking notifies PriceLabs as `booking_cancelled` |
| P3 | HostReservationDetails.js | An expired booking showed its booking date as the payment date | Fixed: no payment date for an expired booking |

## Deploy order

1. Run `backend/ORM/migrations/20261207_booking_awaiting_payment_since.sql` before the code deploys. Every booking read selects all columns, so the column must exist first. Existing Awaiting Payment bookings get 24 hours from the migration.
2. Deploy the code.
3. Run the two `UPDATE ... SET awaiting_payment_since` statements from that migration once more, for bookings that started waiting between steps 1 and 2.
4. Add an EventBridge rule `rate(15 minutes)` that targets `General-Bookings-CRUD-Bookings-develop`. Without it nothing expires.

## Not in scope

- Telling the guest or host that a booking expired, and showing expired requests on the guest dashboard.
- A different hold time per property; the hold is 24 hours for every booking.
