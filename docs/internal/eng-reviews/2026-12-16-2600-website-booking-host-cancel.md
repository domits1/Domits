# #2600 A host cancels a website booking (backend)

Branch: `2600-website-booking-host-cancel`, built on #4311 (website refund guards). PR A of two: this is the backend; the button and confirm step (PR B) follow after this one is merged. Reviewed: every commit before it was made, then the whole branch once more as a review question.

## What changed

- PATCH `/bookings` with `action: "cancel-website-booking"` and a `bookingId`. Every decision comes from the stored booking row: the host of the token must be its host (403 first), it must be a website booking (`STANDALONE_SITE`), the stay must not be closed.
- **Paid:** cancel first, then a full refund of `total_price_minor` through `createCancellationRefund` (the #4311 guards: `reverse_transfer`, `refund_application_fee`, only from the booking's own transfer, one key per payment, an existing refund reused), then save the outcome. A host cancel is always a full refund; the cancellation policy only applies when the guest cancels.
- **Awaiting Payment:** close the Checkout Session at Stripe first, then cancel; no refund.
- **Inquiry:** 400, decline it instead. Cancelled: 409. Any other status: 409.
- The cancellation frees the nights the same way as the other cancels: status Cancelled with `cancelled_at`, and the Channex change in the same transaction; PriceLabs is told. The guest gets a plain text email: the stay is cancelled, and either the full amount is refunded, Domits support arranges the refund, or nothing was charged.
- The reconcile run no longer skips silently a paid session whose booking stopped waiting for it: it sets `refund_status = unknown` and a `refund_error` naming the payment, and logs only the booking and payment ids.

```
cancel ▶ stored row ▶ host? ─no─▶ 403 ▶ website? ─no─▶ 400 ▶ closed? ─yes─▶ 400
           ├ Paid ▶ conditional cancel (+ refund owed, Channex) ─0 rows─▶ 409 just paid / already cancelled
           │         └ refund ▶ save (an error never overwrites "refunded") ▶ email ▶ PriceLabs
           └ Awaiting Payment ▶ expire session ─complete─▶ 409 just paid
                                 └ conditional cancel (Channex) ─0 rows─▶ 409 ▶ email ▶ PriceLabs
```

## What could go wrong and how it is closed

| Risk | Closed by | Test |
|---|---|---|
| Two clicks or two requests at once | The cancel is a conditional update on host, source, status and payment id; only the request that changes the row refunds; the other gets 409 "already cancelled". The #4311 key and refund reuse stay behind it | race test, repository conditions |
| The refund succeeds but saving it fails | The cancel already stored `refund_status = unknown` and the amount owed; the host gets the refund answer; the failed save is logged with the refund id | "answers with the refund and leaves the owed refund on the booking when saving it fails" |
| The cancel fails | Nothing is refunded; the host sees "The booking could not be cancelled. Nothing changed; please try again." | failed cancel, route 500 |
| Stripe refuses the refund or the reversal (for example too little balance on the host's account) | The booking stays cancelled, the error is stored with status `unknown`; the host gets `refund.status = unknown`; the guest email says support arranges the refund | refusal test |
| The guest pays while the host cancels an unpaid booking | The session is expired first; if it is already complete, nothing is cancelled and the host gets "The guest has just paid. Reload the page; you can then cancel the paid booking and the guest gets a full refund." | "does not cancel when the guest has just paid" |
| The reconcile run marks it Paid in between | The conditional cancel finds no row; the same 409 | "reconcile run marked the booking Paid in between" |
| Stripe can not close the payment link | Nothing changes; 502 | Stripe down test |
| The #4311 reuse returns an earlier partial refund (for example one made by hand) | Only a refund of the full amount counts as refunded; otherwise the host gets `unknown` and the guest "support arranges the refund", while the booking keeps the real partial refund | "does not call a partial refund that Stripe already had a full one" |
| A booking id of another host | 403 before anything is read further or changed | table test |
| A payment that comes in for a booking that stopped waiting for it | Flagged on the booking and logged without personal data; a run that lost the race to another run is not flagged | reconcile tests |

## Not taken over

| Where | Finding | Why |
|---|---|---|
| siteCheckoutReconcileService.js | If writing the late payment flag fails, only the error log remains: the next run lists Awaiting Payment bookings only | The log line names the booking; a payment for a booking that left Awaiting Payment before any run saw it needs a Stripe webhook |
| siteCheckoutReconcileService.js | The run summary counts a flagged late payment as skipped | Same as the existing "session does not match its booking" case; the error log is the signal |
| siteBookingHostCancelService.js | A refund that is still pending at Stripe is answered and emailed as "support arranges the refund" | The careful wording; a pending refund that later succeeds is not followed (no `refund.failed` or `refund.updated` webhook) |

## Go-live for a first host

General-Bookings is shared with production and uses the live Stripe key; there is no test mode on acceptance. The first end-to-end run is a real payment and a real refund.

1. Merge #4311 and this PR (and PR B for the button); General-Bookings deploys from acceptance.
2. Check in AWS that an EventBridge rule runs General-Bookings every 5 minutes with `{"action":"reconcileSiteCheckouts"}`; without it a payment is never marked Paid.
3. Check the host's connected account in Stripe: payouts on, and who carries negative balances (`controller.losses.payments`); a refund reverses the host's transfer.
4. Set `DIRECT_BOOKING_SITE_CHECKOUT_ENABLED=true` and `DIRECT_BOOKING_SITE_CHECKOUT_ACCOUNT_IDS` to that host only.
5. First run, with a small real amount on a cheap night of that host's site, paid by someone of the team: request, accept, pay by card, wait for Paid, host cancel. Then check in Stripe: the refund to the card, the transfer reversal on the host's account, the application fee refund, and the booking's refund columns. Write the amounts down.
6. During that run, watch the General-Bookings logs for lines that start with "Website checkout:" or "Website booking:".
7. If anything is off: take the host out of `DIRECT_BOOKING_SITE_CHECKOUT_ACCOUNT_IDS` and leave the flag on. New accepts then go back to the old flow, while the reconcile run keeps settling payment links that are still open. Switching the flag off also stops the reconcile run, so a guest who still pays an open link is never marked Paid. Refund or transfer by hand in Stripe where needed.
8. Without #4302 deployed, the guest emails go out as plain text from the bare address; that does not block the test.
