# #2600 Website checkout: iDEAL next to card, and a host list for the flag

Branch: `site-checkout-ideal-allowlist`, built on `site-checkout-accept` (#4211) and opened against `acceptance` only after #4211 merged. Issue: #2600. Reviewed commits: ece299d18, 6e4c6007f and 181e5b170, and after the second review b8169aa70, 9fef1e37f and 6517fffe8, each before it was made. Result: no blocking findings in the eng-review. The second review found one blocking point, fixed in b8169aa70, and approved in its third round.

Two changes to the website Request to Book payment of #4211:

- `DIRECT_BOOKING_SITE_CHECKOUT_ACCOUNT_IDS` on `General-Bookings-CRUD-Bookings-develop`. The accept only opens a Stripe Checkout when `DIRECT_BOOKING_SITE_CHECKOUT_ENABLED` is `true` and the booking's host is on the list. The host is `booking.hostid` from the database, after the check that it is the logged-in host. The list has the rules of `DIRECT_BOOKING_WEBSITE_CHECKOUT_ACCOUNT_IDS` (Elite): `*` is everyone, empty or not set is nobody, ids are split on spaces, commas, semicolons and new lines, and must match exactly. Every other host keeps today's accept. The reconcile run stays on the flag alone, so the open checkouts of a host who is taken off the list are still settled.
- iDEAL next to card. The session lists `payment_method_types: ["card", "ideal"]` itself and never uses the payment method settings of the Stripe account, which other products share. iDEAL only takes euros, and the session is always in euros: a request whose currency is set and is not EUR is refused with a 409 before any Stripe call (an empty currency means euros, as in the Booking model). Website requests are always in euros today, so this is a guard. When Stripe refuses the session because of the payment method list (iDEAL not active on the platform account), the accept logs it and makes the session again with card only, so the host can still accept; any other Stripe error gives the 502 as before.

## iDEAL with this charge (Stripe docs, 9 December 2026)

- The payment is a destination charge without `on_behalf_of`, so the platform is the business of record. Stripe asks for a payment method capability on the connected account only "for direct charges or charges with `on_behalf_of`". The host's account needs `transfers`, which the accept already checks; the platform account needs iDEAL. `application_fee_amount` works the same for iDEAL as for card.
- iDEAL takes only EUR, from customers in the Netherlands, from 0.50 EUR.
- Its confirmation is immediate: when Checkout completes, `payment_status` is `paid` or the payment failed. Checkout can complete with `payment_status` `unpaid` only for delayed methods (bank debits and transfers), which this session does not offer. The run sets Paid only on `status: complete` with `payment_status: paid`, now pinned by a test.
- No disputes: a guest who wants money back is sent to us by the bank. Refunds are a separate credit, within 180 days.
- The guest sees the platform's name at the bank, as the platform is the settlement merchant.
- iDEAL becomes "iDEAL | Wero", and Stripe asks to move to Wero during 2026 and 2027. The API type stays `ideal` for now.
- Klarna is not added: it allows disputes, which a destination charge takes from the platform balance; Klarna can end access for a high dispute rate on the account that other products share; documents to the guest must name Klarna as payee; customers must finish within 3 hours; and Pay in full in the Netherlands stops at 2,500 EUR.

An iDEAL payment after the session expired: Stripe says an expired session means "No further processing will occur", and expiring a session is how its PaymentIntent is cancelled. The run still checks: before it marks an expired session Failed, it reads the session's PaymentIntent.

- `succeeded`, for this booking, this amount and euros: Paid, with the same conditional update as a completed session, so two runs confirm it once.
- `succeeded` but for another booking, amount or currency: the nights stay blocked and the run logs "the Stripe session does not match its booking".
- `processing`, `requires_action`, `requires_confirmation` or `requires_capture`: the nights stay blocked and the run logs "the session expired while its payment is still open; waiting for Stripe" until Stripe ends it.
- `canceled`, `requires_payment_method` or no PaymentIntent: Failed and the nights open again, as before.
- Stripe cannot be read: nothing changes and the run counts an error.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (8/10) | util/siteCheckout.js | The list parsing repeats `PropertyHandler/util/websiteAccountList.js` | Accepted: moving it to `.shared` changes the PropertyHandler deploy; a refactor can do that later |
| P3 (9/10) | 2026-12-08-2600-site-checkout-accept.md | Its go-live plan only sets the flag; with this PR nobody gets the new flow without the list | The go-live plan below replaces it |
| P2 (6/10) | siteCheckoutAcceptService.js | If iDEAL is not active on the platform account, Stripe refuses every session and the host gets the 502 "We could not prepare the payment with Stripe" | Closed in 9fef1e37f (card only after that refusal) and by go-live step 3 |
| P3 (5/10) | siteCheckoutAcceptService.js | The docs do not show that this refusal names `payment_method_types`; if it does not, the accept keeps the 502 | Accepted: it then fails as before, and go-live step 3 checks iDEAL first |
| P3 (6/10) | siteCheckoutReconcileService.js | A payment that stays open on an expired session keeps the nights blocked with a warning on every run | Accepted: Stripe ends the payment of an expired session; the warning makes a stuck one visible |
| P3 (7/10) | siteCheckoutReconcileService.js | `belongsTo` and `paymentBelongsTo` check the same three things on two objects | Accepted: small and clear |
| Blocking (second review) | siteCheckoutReconcileService.js | A payment that went through after the session expired was only logged, so a guest who paid got no confirmation | Fixed in b8169aa70: recorded Paid when it is for this booking. Tested with two runs |
| Should fix (second review) | siteCheckoutReconcileService.js | `requires_action` on an expired session freed the nights | Fixed in b8169aa70: open payments wait |
| Should fix (second review) | siteCheckoutAcceptService.js | A refusal of iDEAL also stopped card | Fixed in 9fef1e37f |
| Should fix (second review) | siteCheckoutAcceptService.js | A non-EUR booking could still pay by card in its own currency | Not taken over: the commission comes from the euro quote, website requests are always in euros, and a session in another currency would need its own fee check; the 409 is the safe guard |
| Should fix (second review, round 2) | siteCheckoutReconcileService.js | The late payment check compares with euros, not with the booking's own currency | Not taken over: a session exists only after this PR's 409 for other currencies, as the flag goes on only after this PR (go-live step 5) |
| Minor (second review, round 2) | siteCheckoutReconcile.test.js | The waiting test did not cover `requires_capture` | Fixed in 6517fffe8 |

## Not in scope

- The refund in code and the guard on a date edit while a payment is open: Mounir builds those.
- Klarna, see above.
- A Stripe webhook for Checkout: the run asks Stripe every 5 minutes.

## Go-live plan

This replaces the plan in `2026-12-08-2600-site-checkout-accept.md`.

1. Done on 8 December: the migration `20261208_booking_direct_booking_commission.sql` on test and main, checked read-only.
2. Merge #4211, then merge `acceptance` into this branch and merge this PR, then #4203. #4204, #4208 and #4202 are merged. Release #4203 and the rate plan page of #4228 to www with a main release before step 5.
3. Stripe, read-only first: check that iDEAL | Wero is active on the platform account, in test and in live. Nothing changes in the payment method settings, as the session lists its own types. Connected accounts need no iDEAL capability.
4. EventBridge rule `rate(5 minutes)` on `General-Bookings-CRUD-Bookings-develop` with the constant input `{"action":"reconcileSiteCheckouts"}`, and permission for EventBridge to invoke the function.
5. Set `DIRECT_BOOKING_SITE_CHECKOUT_ACCOUNT_IDS` to the test host's id only, then `DIRECT_BOOKING_SITE_CHECKOUT_ENABLED=true`. Before that, count the open website requests without a commissionable amount; those hosts get the decline message.
6. With the test host: accept one request and pay by card, accept another and pay by iDEAL. Both are Paid within about 5 minutes, and the application fee in Stripe is 4.9% or 4.5% of the nights. Let a third link expire: it becomes Failed and the nights are open again. The function uses the live Stripe key unless `STRIPE_MODE=test`, so on production these are real payments: use short, cheap stays and refund them afterwards by hand with `reverse_transfer` and `refund_application_fee`.
7. Mounir's follow-up merged: the refund in code (`reverse_transfer` and `refund_application_fee`) and the guard on a date edit while a payment is open. Until then refund by hand in Stripe with both options, and do not change the dates of an Awaiting Payment website booking.
8. Then add hosts by id. Use `*` only after that.

Switching off: take a host off the list, and that host's next accept is the old one while open checkouts still settle; or set the flag to anything but `true`, and the run stops, so open checkouts wait until it is on again.

When the run logs "the session expired while its payment is still open" for more than a day, or "the Stripe session does not match its booking": look up the PaymentIntent in Stripe. If it was paid for this stay, set the booking Paid with that PaymentIntent id; otherwise refund it with `reverse_transfer` and `refund_application_fee` and decline the request.
