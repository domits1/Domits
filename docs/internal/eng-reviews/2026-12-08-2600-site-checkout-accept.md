# #2600 Accept a website request into a Stripe Checkout

Branch: `site-checkout-accept`, on top of `direct-booking-commission` (#4208). Issue: #2600. Reviewed commits: 83c8d9a73, c430814da, the merge 044734865, a78786931, c54d2ffc2 and, after the review of 8 December, 1c9073076, 6b05f3202, 6d3b54855, 4c1fb4840, 92ae54f93, after the second review 473819604 and b4a9689c9, and after the third review and the review of the whole chain 44d71e026 and 1f1f6e792, each before it was made. 8e835ed7e was reviewed after it was made; the review found nothing. Result: no blocking findings.

Scope is Request to Book on a direct booking website. Book Instantly (#4023) is not part of this round. Everything runs only when `DIRECT_BOOKING_SITE_CHECKOUT_ENABLED` is `true`; with the flag off, accept works as it does today.

```
host accepts a website request (token, and only the booking id in the body)
  ▼
bookingService.acceptInquiry: booking from the database, host = token, status Inquiry
  ├─ flag off, or not a website booking ─▶ today's accept and marketplace payment
  ▼
SiteCheckoutAcceptService.accept
  1. stored commissionable amount and total present        else 409, nothing created
  2. host's connected account: charges, payouts, transfers  else 409, nothing created
     nights still open in Domits and external calendars       else 409, nothing created
  3. site address the website serves, primary first         else 409, nothing created
  4. commission: current plan, Elite 4.5% or else 4.9%
  5. Stripe Checkout Session: destination charge, fee = commission,
     expires in 23 hours, its own idempotency key per accept
  6. one transaction: Inquiry ▶ Awaiting Payment with session id, rate, fee;
     overlapping requests declined
       refused (dates taken or changed) or not saved ─▶ expire the session
       an error after the save went through ─▶ go on as accepted
  7. email the guest Stripe's link; a failed email still returns the link to the host
  ▼
reconcile run (#4204), every 5 minutes
  paid ▶ Paid, PaymentIntent id kept for refunds    expired ▶ Failed, nights open again
```

The risks from the go-live request, each with the test that closes it, are listed in the PR description.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | bookingService.js | The payment callback could mark a website booking Paid with the session id from the guest's link. | Fixed in a78786931. Tested. |
| P2 (8/10) | siteCheckoutAcceptService.js | An account without the transfers capability failed at Stripe with a "try again" message. | Fixed in c54d2ffc2: the clear 409. Tested. |
| P1 (8/10) | siteCheckoutAcceptService.js | Review of 8 December: a key per minute let a failed tab expire the session another tab stored, and a retry in the same minute got the expired session back. | Fixed in 1c9073076: a key per accept. Tested. |
| P1 (8/10) | bookingService.js | Review of 8 December: a decline in another tab could overwrite an accepted booking whose guest has a link. | Fixed in 6b05f3202, also for the marketplace. Tested. |
| P2 (7/10) | reservationRepository.js | Review of 8 December: a date edit before the lock left the session for the old stay. | Fixed in 6d3b54855. Tested. |
| P2 (7/10) | siteCheckoutAcceptService.js | Review of 8 December: a failed save passed the database error to the host. | Fixed in 4c1fb4840: a safe 500, or go on when the save went through. Tested. |
| P2 (7/10) | siteCheckoutRepository.js | Review of 8 December: a published site with only a pending fallback address was refused. | Fixed in 92ae54f93. Tested. |
| P3 (5/10) | host screens | Review of 8 December: a failed email or a refusal looks like a plain success or failure on acceptance. | #4203 shows the link and the refusal text. A crash between the save and the email loses the link; the session expires after 23 hours and the guest is told. |
| P1 (8/10) | siteCheckoutAcceptService.js | Second review of 8 December: nights closed or booked in an external calendar after the request still got a payment link. | Fixed in 473819604 with the checks the request uses. Tested. |
| P3 (6/10) | siteCheckoutAcceptService.js | Second review of 8 December: a site without an address got a 502 that blamed Stripe. | Fixed in b4a9689c9: a 409 that says to publish it. Tested. |
| P1 (9/10) | siteCheckoutRepository.js | Review of the whole chain: `Standalone_Site_Domain` is not in `ORM/util/database/Tables.js`, so every website accept would fail once the flag is on; the mocked tests could not see it. | Fixed in 1f1f6e792: raw SQL, as PropertyHandler reads this table. |

## Not in scope

- Book Instantly (#4023).
- Second review of 8 December, not blocking: a date edit after the accept (the edit has no status check for any booking); a lost answer or crash between the save and the email (the session expires after 23 hours and the guest is told); a DSQL conflict on a racing decline gives a 500 instead of the reload text (the accepted row stays safe); database errors pass their text through the shared PATCH handler, as everywhere in this API; after a recovered save the declined count is 0 until a reload; the race tests use mocks, as the DSQL integration test needs a live database. Third review and chain review, not blocking: a date edit just before or after the accept (the date edit has no status check for any booking and the stored total is charged; follow-up issue), a calendar closure in the seconds between the check and the save, an unpublished site as return address, and the payment callback without a token for marketplace payments.
- A Stripe webhook for Checkout: the reconcile run asks Stripe every 5 minutes instead, so a payment shows as Paid within about 5 minutes.
- The `Expired` status of #4196: website checkouts end as `Failed` until it exists. Whichever of the two merges second makes the #4196 run skip bookings whose payment id starts with `cs_`.
- Requests sent before #4208 have no commissionable amount: accept refuses them and asks the host to decline and ask for a new request.

## Go-live plan

1. Run `backend/ORM/migrations/20261208_booking_direct_booking_commission.sql` on test and main in autocommit, one statement at a time. Its last query must show, for both schemas, the two cents columns as bigint and `commission_rate` as numeric 5 and 4, all nullable.
2. Merge in this order: #4204, #4208, this PR, then #4203. #4202 can merge any time. The flag stays off, so the deploys change nothing. Release #4203 to www with a main release before step 4: with the old page a failed email loses the link.
3. Create an EventBridge rule with `rate(5 minutes)` on `General-Bookings-CRUD-Bookings-develop`, with the constant input `{"action":"reconcileSiteCheckouts"}`, and give EventBridge permission to invoke the function.
4. Set `DIRECT_BOOKING_SITE_CHECKOUT_ENABLED=true` on `General-Bookings-CRUD-Bookings-develop`. To switch off, set it to anything else; open sessions then wait until the flag is on again.
5. Before step 4, count the open website requests without a commissionable amount; those hosts get the decline message.

Refunds: refund the PaymentIntent in `paymentid` with `reverse_transfer: true` and `refund_application_fee: true`, so the host's share and the commission both go back.
