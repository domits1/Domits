# #3099 Open the Elite checkout to listed accounts only, and let a host pay once

Branch: `elite-checkout-allowlist`, from `acceptance`. Issue: #3099. Reviewed commits: 5c3c4d304, d7a39fafd, 05a2ff15d, b0067c145, 1e20a0ab8 and 7357fa4fd, each before it was made. Result: no blocking findings.

The checkout stays off: nothing here turns on `DIRECT_BOOKING_WEBSITE_CHECKOUT_ENABLED`. Once it is on, only the accounts on `DIRECT_BOOKING_WEBSITE_CHECKOUT_ACCOUNT_IDS` can start an Elite checkout (`*` is everyone, empty or missing is nobody), and a host can not pay for Elite twice.

```
PATCH /property/website/rate-plan { plan: "elite" }        account from the token, never from the body
  ├─ checkout off ─────────────────────────────────▶ 503
  ├─ account not on the checkout list ─────────────▶ 403 "Elite checkout is not open for your account yet."
  ▼
one Stripe customer per account: plan row ─▶ search metadata['domitsWebsiteAccountId'] ─▶ create (idempotency key per account)
  ├─ Stripe has an active, trialing, past_due or unpaid subscription ─▶ 409 "You already have an Elite subscription..."
  ├─ an open Elite session of this account ────────────────────────────▶ that session (oldest kept, others expired)
  ▼
new session (card only) ─▶ read the open sessions again ─▶ oldest kept, others expired ─▶ its URL
any Stripe failure ─▶ 502 "We could not start the checkout with Stripe...", logged, no plan written

webhook, a new subscription for an account whose plan shows another one that Stripe still has as current
  ─▶ not activated, the first paid Elite stays, logged "a second subscription for one account was not activated"
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | directBookingWebsiteRatePlanService.js | Checkout could only be on for everyone at once. | Closed: `isEliteCheckoutOpenFor` checks the account of the token against the list for both the plan answer (`checkoutEnabled`) and the PATCH (403); a body `accountId` does nothing. |
| P1 (9/10) | websiteEliteCheckout.js | Two tabs or a double click made two sessions, and a host who paid in one tab could pay again before the webhook arrived. | Closed: one customer per account, a 409 while Stripe has a current subscription, the open session returned, and after a create the oldest open session is kept and the others expired, so both tabs get one URL. |
| P2 (9/10) | websiteEliteCheckout.js | A Stripe call fails halfway. | Closed: a customer made before the failure is found again (search, or the idempotency key within 24 hours); a session made before a failed read is still returned; a failed expire is logged and the oldest is returned; every other failure is a 502 without Stripe details and writes no plan. |
| P2 (8/10) | directBookingWebsiteStripeRepository.js | The shared Stripe account's default payment methods can change. | Closed: the session asks for `payment_method_types: ["card"]`. |
| P2 (8/10) | DirectBookingWebsitePlanSection.jsx | Every refusal read "Stripe checkout couldn't be started. Please try again.", so a host with a subscription would try again. | Closed: 403 and 409 show the server's message; other failures keep the general message. |
| P2 (9/10) | directBookingWebsiteRatePlanService.js | A second subscription that still gets through replaced the first plan row while the first kept billing. | Closed: the webhook keeps the first paid Elite, does not activate the second and logs both ids; a first subscription that Stripe already ended is replaced as before. Nothing is cancelled or refunded automatically. |
| P3 (6/10) | websiteEliteCheckout.js | A session paid between the subscription check and the session list lets a new session start. | Accepted: the window is short and the webhook check above catches a second subscription. |
| P3 (5/10) | websiteEliteCheckout.js | An open session from before a price change is reused. | Accepted: sessions expire after 24 hours. |

Checks: guards broken on purpose, each turned a test red: 4 of 4 for one checkout (each tab keeping its own session, no subscription check, no reuse of an open session, a new customer every time) and 3 of 3 for the second subscription (no check, the kept subscription not read live, a check that only sees plans that already started). The tests go through the controller, the service and the repository with an in-memory plan store and a Stripe fake that keeps customers, sessions and subscriptions, with failures and two requests held until both are in flight. Web `npm test`: 350 suites and 5300 tests green. Backend `npm test`: 561 suites green; the 5 red ones are red on acceptance locally too.

## Not in scope

- Turning the checkout on and filling the list: an AWS change, after PR 2 and PR 3.
- What to do with a logged second subscription: cancel it at once and refund its invoice by hand in Stripe, then tell the host. An alarm on the log line can come later.
