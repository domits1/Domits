# #2600 Accept a website request into a Stripe Checkout

Branch: `site-checkout-accept`, on top of `direct-booking-commission` (#4208). Issue: #2600. Reviewed commits: 83c8d9a73, c430814da, the merge 044734865, a78786931 and c54d2ffc2, each before it was made. 8e835ed7e was reviewed after it was made; the review found nothing. Result: no blocking findings.

Scope is Request to Book on a direct booking website. Book Instantly (#4023) is not part of this round. Everything runs only when `DIRECT_BOOKING_SITE_CHECKOUT_ENABLED` is `true`; with the flag off, accept works as it does today.

```
host accepts a website request (token, booking id in the path only)
  ▼
bookingService.acceptInquiry: booking from the database, host = token, status Inquiry
  ├─ flag off, or not a website booking ─▶ today's accept and marketplace payment
  ▼
SiteCheckoutAcceptService.accept
  1. stored commissionable amount and total present        else 409, nothing created
  2. host's connected account: charges, payouts, transfers  else 409, nothing created
  3. site address (primary, active)                         else 502, nothing created
  4. commission: current plan, Elite 4.5% or else 4.9%
  5. Stripe Checkout Session: destination charge, fee = commission,
     expires in 23 hours, idempotency key per booking and minute
  6. one transaction: Inquiry ▶ Awaiting Payment with session id, rate, fee;
     overlapping requests declined
       refused or failed ─▶ expire the session unless the booking already holds it
  7. email the guest Stripe's link; a failed email still returns the link to the host
  ▼
reconcile run (#4204), every 5 minutes
  paid ▶ Paid, PaymentIntent id kept for refunds    expired ▶ Failed, nights open again
```

## Risks and the tests that close them

| Risk | How it is closed | Test |
|---|---|---|
| The host accepts twice at the same time | The accept transaction only moves an Inquiry; the second accept is refused and its session is expired unless it is the stored one. The idempotency key gives both the same session within a minute. | `siteCheckoutAccept`: "gives two accepts at the same moment one session, one email, and keeps the stored session open" |
| The guest opens the link twice or pays twice | One Checkout Session per booking; Stripe completes a session once. The reconcile run marks Paid with a write that only matches `Awaiting Payment` and the same session id. | `siteCheckoutReconcile` (#4204): "handles a payment seen by two runs at the same moment only once" |
| The guest pays after the hold expired and the dates are taken | The session expires after 23 hours, so Stripe refuses a late payment. An overdue open session is expired at Stripe before the nights open again; a payment that arrives in that moment wins. | `siteCheckoutReconcile`: "expires an open session at Stripe first when its time is up, then frees the nights", "marks Paid, never Failed, when the guest pays just as the time runs out" |
| The plan changes between accept and payment | Rate and fee are fixed in the session and stored on the booking at accept. | `siteCheckoutAccept`: "fixes the session, rate and fee on the booking when it is accepted" |
| The host has no connected account or it cannot receive payouts | Accept says so with a 409 and creates nothing. | `siteCheckoutAccept`: "refuses with 409 and creates nothing when the host ..." (no account, no payments, no payouts, no transfers) |
| A booking id or amount from the request decides what is charged | Only the booking id comes from the path; the host comes from the token, the amount from the stored quote total. | `siteCheckoutAcceptRoute`: "refuses another host's website request before anything is created"; `siteCheckoutAccept`: "opens a Stripe Checkout for the stored quote total ..." |
| A guessable or reusable payment link | The link is Stripe's own Checkout URL; there is no token of ours. It expires with the session. | `siteCheckoutAccept`: "emails the guest Stripe's own payment link, no link of ours" |
| The callback or the reconcile run handles one payment twice | The payment callback takes no token, and the session id is in the guest's link, so it ignores session ids; only the reconcile run, which asks Stripe, settles a website checkout. | `siteCheckoutAcceptRoute`: "leaves a website checkout alone when confirmPayment / failPayment gets its session id" |
| A step fails halfway | Session created but the save fails: the session is expired. Email fails: the accept stands and the host gets the link. Paid but the email fails: the booking stays Paid and the error is logged. | `siteCheckoutAccept`: "expires its session when saving the accept fails", "still accepts and hands the host the link when the email fails"; `siteCheckoutReconcile`: "keeps the booking Paid when the email fails, and logs it" |

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | siteCheckoutAcceptService.js | An idempotency key without the minute blocked a new accept for 24 hours after a refused one. | Fixed in 83c8d9a73 before the commit. Tested. |
| P1 (9/10) | bookingService.js | The payment callback could mark a website booking Paid with the session id from the guest's link. | Fixed in a78786931. Tested. |
| P2 (8/10) | siteCheckoutAcceptService.js | An account without the transfers capability failed at Stripe with a "try again" message. | Fixed in c54d2ffc2: the clear 409. Tested. |
| P3 (3/10) | reservationController.js | The payment callback has no token for marketplace payments either. | Existing behaviour, not changed here. |

## Not in scope

- Book Instantly (#4023).
- A Stripe webhook for Checkout: the reconcile run asks Stripe every 5 minutes instead, so a payment shows as Paid within about 5 minutes.
- The `Expired` status of #4196: website checkouts end as `Failed` until it exists. Whichever of the two merges second makes the #4196 run skip bookings whose payment id starts with `cs_`.
- Requests sent before #4208 have no commissionable amount: accept refuses them and asks the host to decline and ask for a new request.

## Go-live plan

1. Run `backend/ORM/migrations/20261208_booking_direct_booking_commission.sql` on test and main in autocommit, one statement at a time. Its last query must show, for both schemas, the two cents columns as bigint and `commission_rate` as numeric 5 and 4, all nullable.
2. Merge in this order: #4204, #4208, this PR, then #4203. #4202 can merge any time. The flag stays off, so the deploys change nothing.
3. Create an EventBridge rule with `rate(5 minutes)` on `General-Bookings-CRUD-Bookings-develop`, with the constant input `{"action":"reconcileSiteCheckouts"}`, and give EventBridge permission to invoke the function.
4. Set `DIRECT_BOOKING_SITE_CHECKOUT_ENABLED=true` on `General-Bookings-CRUD-Bookings-develop`. To switch off, set it to anything else; open sessions then wait until the flag is on again.
5. Before step 4, count the open website requests without a commissionable amount; those hosts get the decline message.

Refunds: refund the PaymentIntent in `paymentid` with `reverse_transfer: true` and `refund_application_fee: true`, so the host's share and the commission both go back.
