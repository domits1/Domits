# #2600 Website checkout: refund guards and locked dates of website bookings

Branch: `2600-website-checkout-refund-guards`, base `acceptance`. Two gaps that block switching on `DIRECT_BOOKING_SITE_CHECKOUT_ENABLED` for guests. Reviewed: every commit before it was made, then the whole branch once more as a review question.

## What changed

- **Refund of a website booking.** A website checkout is a Stripe destination charge with `application_fee_amount`: the host's connected account gets the money at payment. `createStripeRefund` now gets the stored booking row. For a booking whose stored `booking_source` is `STANDALONE_SITE` it refunds with `reverse_transfer: true` and `refund_application_fee: true`, only from that booking's own payment (`transfer_data.destination` set and `metadata.bookingId` equal to the booking id), with one idempotency key per payment (`refund-<paymentIntentId>`), and it uses a refund Stripe already has for that payment instead of creating another. Every other booking sends exactly the old request.
- **Dates of a website booking.** `modifyBookingDates` refuses every website booking with a 400 that says what to do instead: Paid (support cancels and refunds, then a new booking), Awaiting Payment (the link expires within a day, then a new request) and every other status, such as Inquiry (decline the request, then a new one). The checkout charges `total_price_minor` of the requested nights, so a request whose dates changed would be charged for the old ones. The check runs after the host check, so another host still gets the 403. The only screen that changes dates is the internal Channex admin panel; it shows the text as "PATCH /bookings failed with status 400: <text>".

```
refund ▶ stored booking row ▶ website? ── no ──▶ old request, key refund-<pi>-<amount>
                                └ yes ▶ payment is its own transfer to the host? ── no ──▶ no refund, refund_error, status unknown
                                         └ yes ▶ Stripe already has a refund for it? ── yes ──▶ use that refund, create none
                                                  └ no ▶ refund + reverse_transfer + refund_application_fee, key refund-<pi>
```

Saving the outcome (`recordGuestRefund`, every booking) never overwrites a stored `refunded` row.

## Stripe, from the docs (checked 2026-12-16)

- Default for a destination charge: the connected account keeps the transferred money and the platform covers the refund. `reverse_transfer` pulls it back; on a partial refund "a proportional amount of the transfer is reversed".
- `refund_application_fee`: on a partial refund the fee is refunded "in an amount proportional to the amount of the charge refunded"; for a destination charge it requires `reverse_transfer`. Example: 1,000 paid with a 150 fee, refund 500: 500 comes back from the host, 75 of the fee goes back to the host, the host keeps 425 net.
- A reversal can take the host's balance below zero. Who carries that loss is set per connected account (`controller.losses.payments`); with `application` it is Domits, which then holds a reserve. Stripe advises a balance check before a refund. The docs do not say what `refunds.create` returns when the reversal cannot be made; the code treats any error from that call the same way.
- If a refund fails after it was created, its amount returns to the platform balance while the reversal stands: the host's share then sits with Domits until someone transfers it back.

## What could go wrong and how it is closed

| Risk | Closed by |
|---|---|
| Domits refunds the guest while the host keeps the money and Domits keeps the fee | Reversal flags for website bookings ("takes the money back from the host's transfer…") |
| A partial refund reverses too much or too little | Stripe reverses proportionally; test "a partial refund reverses the same share…" |
| A website booking is refunded from a payment that is not its own, or not a destination charge | No refund, `refund_error` names the payment and the booking (two tests) |
| The host's balance is too low and Stripe refuses the reversal | One call, no retry, nothing created, no refund notice; the booking stays cancelled with the error and status `unknown` (test) |
| Two refunds of one payment at the same time | One key per website payment: Stripe returns the first refund for the same request and refuses another amount (test with a fake Stripe that keeps keys like Stripe does) |
| A retry after Stripe's 24 hour key expiry refunds again | Before creating, the most recent refund of the payment is listed and used, whatever its status: a failed refund keeps its reversal, so a new one would reverse the host's transfer twice (test: Stripe already has a refund, none is created; review Puok) |
| A losing attempt overwrites a stored successful refund with `unknown` | The update only runs while the stored status is not `refunded` (test with the real SQL against SQLite, both orders; review Puok) |
| A refund after the dates changed | A website booking can no longer change dates in any status, so the refund is on the paid stay (tests per status) |
| A request whose dates change while it is Inquiry is charged for the old nights | Refused too, with "decline the request and let the guest send a new one" (Inquiry and Declined tests; a marketplace Inquiry still changes) |
| A booking id that belongs to another host | Date change: 403 before any payment information (test). Refund: only the booking's own guest, from the stored row |
| Every other booking changes behaviour | Marketplace test with the exact old request and key; `refund.test.js` unchanged |

## Not taken over

| Where | Finding | Why |
|---|---|---|
| reservationController.js `createCancellationRefund` | When an existing refund is reused, `REFUND_INITIATED` is sent again for the same refund id | No money moves; avoiding it changes the return of `createStripeRefund` |
| reservationRepository.js `recordGuestRefund` | A later correction of a stored `refunded` row (for example a refund that failed after it succeeded) needs its own path | No such correction exists yet; there is no `refund.failed` webhook |
| Refunds | A refund that fails later (asynchronously) is not followed | No `refund.failed` webhook exists; a failure leaves the host's share with Domits |

## Not in scope, for Karim to decide

- Marketplace bookings are destination charges too (`stripeRepository.js`, `transfer_data` and `application_fee_amount`), and their guest refunds run without `reverse_transfer`: Domits pays those refunds today.
- No code path refunds a website booking yet: a website guest has no login and a `dbw-` id, and there is no host refund. Until there is one, support refunds by hand in Stripe and must tick "reverse transfer" and "refund application fee".
