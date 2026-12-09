# #1652 Settle paid and expired website checkouts

Branch: `site-checkout-reconcile`, from `acceptance`. Issue: #1652. Reviewed commits: bc1aaa3ce, c980b6b3a and a8a19988e, and after the review of 8 December 830dc2c13, 34adc8e4b and fb2d7dffc, each before it was made. Result: no blocking findings.

A website booking request that the host accepts gets a Stripe Checkout session (PR B2). This PR settles those sessions: a scheduled run finds the website bookings that wait for a session, marks them Paid when Stripe says paid, and Failed with the nights opened again when the session expired. Everything is behind `DIRECT_BOOKING_SITE_CHECKOUT_ENABLED`; with the flag off the run reads nothing.

```
EventBridge, every 5 minutes, input {"action":"reconcileSiteCheckouts"}
  ▼
index.js ─▶ controller.reconcileSiteCheckouts ─▶ SiteCheckoutReconcileService.run
  flag off ─────────────────────────────────────────────────▶ nothing read
  ▼
bookings: Awaiting Payment, STANDALONE_SITE, paymentid cs_*, oldest first, 50 per run
  ▼ per booking: checkout.sessions.retrieve(paymentid)
  ├─ open, time left ───────────────────────────────────────▶ skipped
  ├─ open, time up ─▶ checkout.sessions.expire ─▶ refused ─▶ read again (paid wins)
  ├─ complete + paid, same booking, amount and eur ──────────▶ Paid, paymentid = pi_..., BOOKING_PAID outbox, emails
  ├─ complete + paid, but another booking or amount ─────────▶ skipped, logged
  └─ expired ─────────────────────────────────────────────────▶ Failed, Channex and SiteMinder open the nights, email
every write: WHERE status = 'Awaiting Payment' AND paymentid = session id, so a second run changes nothing
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | siteCheckoutReconcileService.js | Freeing the nights while the guest can still pay. | Closed: only when Stripe says expired; when the expire is refused the session is read again, and a paid one becomes Paid. Tested. |
| P1 (9/10) | reservationRepository.js | Two runs handling one payment. | Closed: the conditional write lets one run win; the loser sends no email; the outbox insert uses orIgnore. Tested. |
| P2 (9/10) | siteCheckoutEmails.js | A failed property or host lookup stopped the guest email. | Fixed: falls back to "the property" and no host email; the guest is always emailed. Tested. |
| P2 (8/10) | siteCheckoutReconcileService.js | A paid session that does not match its booking (booking id, amount, currency). | Closed: not marked Paid, logged on every run for support. |
| P1 (8/10) | siteCheckoutReconcileService.js | Review of 8 December: a session of another booking could be expired or marked Failed. | Fixed: the booking id is checked before any action. Tested. |
| P2 (8/10) | siteCheckoutEmails.js | The mail service answers 500 without an error, so a failed email looked sent. | Fixed: a 500 or a function error counts as failed. Tested. |
| P2 (7/10) | siteCheckoutReconcileService.js | An expire refused for another reason counted as a skip. | Fixed: it counts as an error and is logged. Tested. |
| P3 (5/10) | reservationRepository.js | Every run starts with the same 50; the unauthenticated payment callback can fail a site booking. | Accepted: a warning when a run is full; the callback guard comes with PR B2, which creates the sessions. |

## Not in scope

- The finance notification `GUEST_PAYMENT_RECEIVED` for website payments: a follow-up.
- Ignoring site sessions in the unauthenticated payment callback: PR B2, where sessions are created.
- The Expired status of #4196: this run uses Failed until that exists. Whichever merges second makes the #4196 run skip `paymentid` values that start with `cs_`.
- A Stripe webhook: the run confirms within 5 minutes and needs no new route or secret.

## Go-live

EventBridge rule `rate(5 minutes)` on `General-Bookings-CRUD-Bookings-develop` with constant input `{"action":"reconcileSiteCheckouts"}`, then `DIRECT_BOOKING_SITE_CHECKOUT_ENABLED=true`. The full plan is in the PR B2 description.
