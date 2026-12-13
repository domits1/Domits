# #3099 Open the Elite checkout to listed accounts only, and let a host pay once

Branch: `elite-checkout-allowlist`, from `acceptance`. Issue: #3099. Reviewed commits: 5c3c4d304, d7a39fafd, 05a2ff15d, b0067c145, 1e20a0ab8 and 7357fa4fd, and after the review of 4 December e2cba175a, c4083cb05, 749b72cb6, 62e2695d9, 8498e5686, 514f39e12, b8231830a and 4028ee8fa, and after the review of 6 December a4bab75ca and 2ca6eda72, each before it was made. Result: no blocking findings.

The checkout stays off: nothing here turns on `DIRECT_BOOKING_WEBSITE_CHECKOUT_ENABLED`. Once it is on, only the accounts on `DIRECT_BOOKING_WEBSITE_CHECKOUT_ACCOUNT_IDS` can start an Elite checkout (`*` is everyone, empty or missing is nobody), and a host who already pays, or has an open checkout, gets a 409 or that open checkout instead of a new one. The rare cases that remain are in the table below.

```
PATCH /property/website/rate-plan { plan: "elite" }        account from the token, never from the body
  ├─ checkout off ─────────────────────────────────▶ 503
  ├─ account not on the checkout list ─────────────▶ 403 "Elite checkout is not open for your account yet."
  ▼
one Stripe customer per account: plan row ─▶ search metadata['domitsWebsiteAccountId'] ─▶ create (idempotency key per account and email, kept by Stripe for 24 hours)
  ├─ Stripe has an active, trialing, past_due, unpaid, incomplete or paused subscription, all pages read after the open sessions ─▶ 409 "You already have an Elite subscription..."
  ├─ an open Elite session of this account ────────────────────────────▶ that session (oldest kept, others expired)
  ▼
new session (card only, idempotency key per account and 10 minutes, so two tabs get one session) ─▶ read the open sessions again ─▶ oldest kept, others expired ─▶ its URL
a Stripe failure before a session exists ─▶ 502 "We could not start the checkout with Stripe...", logged, Elite not granted (a first Essentials row may exist, as before)
a failed read after the create ─▶ the session it made; a failed expire ─▶ logged, the oldest session returned

webhook, a new subscription for an account whose plan shows another one that Stripe still has as current
  ─▶ not activated, the first paid Elite stays, logged "a second subscription for one account was not activated"
  checked again inside the write transaction, so a first subscription saved in between is never replaced
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | directBookingWebsiteRatePlanService.js | Checkout could only be on for everyone at once. | Closed: `isEliteCheckoutOpenFor` checks the account of the token against the list for both the plan answer (`checkoutEnabled`) and the PATCH (403); a body `accountId` does nothing. |
| P1 (9/10) | websiteEliteCheckout.js | Two tabs or a double click made two sessions, and a host who paid in one tab could pay again before the webhook arrived. | Closed: one customer per account, a 409 while Stripe has a current subscription, the open session returned, and after a create the oldest open session is kept and the others expired, so both tabs get one URL. |
| P2 (9/10) | websiteEliteCheckout.js | A Stripe call fails halfway. | Closed: a customer made before the failure is found again (search, or the idempotency key within 24 hours); a session made before a failed read is still returned; a failed expire is logged and the oldest is returned; every other failure is a 502 without Stripe details and grants no Elite. |
| P2 (8/10) | directBookingWebsiteStripeRepository.js | The shared Stripe account's default payment methods can change. | Closed: the session asks for `payment_method_types: ["card"]`. |
| P2 (8/10) | DirectBookingWebsitePlanSection.jsx | Every refusal read "Stripe checkout couldn't be started. Please try again.", so a host with a subscription would try again. | Closed: 403 and 409 show the server's message; other failures keep the general message. |
| P2 (9/10) | directBookingWebsiteRatePlanService.js | A second subscription that still gets through replaced the first plan row while the first kept billing. | Closed: the webhook keeps the first paid Elite, does not activate the second and logs both ids; a first subscription that Stripe already ended is replaced as before. Nothing is cancelled or refunded automatically. |
| P1 (9/10) | directBookingWebsiteStripeRepository.js | Review of 4 December: two tabs still got two payable sessions when the read after the create failed, or when the first session was paid between the subscription check and the session list. | Closed: the session is created with an idempotency key per account and 10-minute window, so the second tab gets the same session, also when it is already paid. |
| P1 (9/10) | directBookingWebsiteStripeRepository.js | Second review: with a 10-minute window on the customer key, two tabs on both sides of a boundary each created a customer while the Stripe search lagged, and so two payable sessions. | Closed: the customer key is per account and email without a window; Stripe keeps it 24 hours, and after that the search finds the customer. |
| P1 (9/10) | directBookingWebsiteRatePlanRepository.js | Review of 4 December: two webhooks checked before either wrote, then the later one expired the first paid row. | Closed: `activatePaidPlan` checks again inside its transaction and refuses a current paid row of another subscription, logged as a second subscription. A subscription that Stripe already confirmed as ended may still be replaced, so a host can pay again when the cancellation webhook is late. |
| P2 (9/10) | directBookingWebsiteStripeRepository.js | Review of 4 December: incomplete and paused subscriptions did not block a new checkout, and only the first 100 were read. | Closed: both block, and every page is read. |
| P3 (7/10) | directBookingWebsiteStripeRepository.js | Two tabs on both sides of a 10-minute boundary get two session keys on the same customer. Review of 6 December: when the first tab paid between the second tab's subscription check and its session list, the second tab got a new payable session. | Closed for that payment: the open sessions are read before the subscriptions, so a payment between the two reads shows up as a current subscription and a 409. Accepted otherwise: the oldest open session is still kept, and the webhook check catches a second subscription. |
| P3 (5/10) | websiteEliteCheckout.js | An open session from before a price change is reused. | Accepted: sessions expire after 24 hours. |
| P3 (5/10) | websiteEliteCheckout.js | Review of 6 December: a failed expire after a failed read, or an email change within a minute of a failed checkout, can leave a second payable session or a second customer. | Accepted: each needs a Stripe failure at that moment; the webhook keeps the first paid Elite and logs a second subscription. |

Checks: guards broken on purpose, each turned a test red: 4 of 4 for one checkout (each tab keeping its own session, no subscription check, no reuse of an open session, a new customer every time) and 3 of 3 for the second subscription (no check, the kept subscription not read live, a check that only sees plans that already started). The tests go through the controller, the service and the repository with an in-memory plan store and a Stripe fake that keeps customers, sessions and subscriptions, with failures and two requests held until both are in flight. Web `npm test`: 355 suites and 5354 tests green. Backend `npm test`: 572 suites green; the 5 red ones are red on acceptance locally too.

## Not in scope

- Turning the checkout on and filling the list: an AWS change, after PR 2 and PR 3.
- What to do with a logged second subscription: cancel it at once and refund its invoice by hand in Stripe, then tell the host. An alarm on the log line can come later.
