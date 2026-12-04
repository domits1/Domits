# #3099 Read the subscription live in the website plan webhook, whatever the endpoint API version

Branch: `elite-checkout-webhook-versions`, from `acceptance`. Issue: #3099. Reviewed commit: fa1c47c2b, before it was made. Result: no blocking findings.

The live Stripe webhook endpoint for `/property/website/rate-plan/webhook` is on API version 2023-10-16, while the code read the basil shape. On 2023-10-16 a failed invoice has `subscription` at the top and no `parent`, so `invoice.payment_failed` was ignored without a trace. Every event also wrote the status and dates of its own payload, so an old event could set an old status.

```
signed event (constructEvent, real signature check)
  ├─ not one of the four events ─────────────────────────────▶ 200 { handled: false }
  ▼
subscription id only:
  checkout.session.completed      session.subscription (mode subscription)
  customer.subscription.updated   subscription.id
  customer.subscription.deleted   subscription.id
  invoice.payment_failed          invoice.subscription (2023-10-16) or invoice.parent.subscription_details.subscription (basil)
  ├─ none ───────────────────────────────────────────────────▶ 200, nothing written
  ▼
stripe.subscriptions.retrieve(id)   live, basil shape from the SDK
  ├─ resource_missing ───────────────────────────────────────▶ 200, logged, nothing written
  ├─ other Stripe error ─────────────────────────────────────▶ error answer, Stripe retries, nothing written
  ▼
account from the live subscription's metadata (or the session's, for checkout)
  ├─ live status canceled ──▶ Elite ends at ended_at, Essentials starts
  └─ otherwise ─────────────▶ the plan row takes the live status and end date, or a paid Elite starts
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | directBookingWebsiteRatePlanService.js | `invoice.payment_failed` on a 2023-10-16 endpoint found no subscription and did nothing. | Fixed: `readEventSubscriptionId` reads `invoice.subscription` and falls back to the basil `parent.subscription_details.subscription`; tested on both shapes. |
| P1 (9/10) | directBookingWebsiteRatePlanService.js | `customer.subscription.updated` and `invoice.payment_failed` wrote the status of the event, so a late event could set an old status, and a failed invoice whose retry already succeeded set PAST_DUE. | Fixed: all four events fetch the subscription live before any write; status and dates come only from it. A test sends a payload that says the opposite of the live subscription. |
| P2 (9/10) | directBookingWebsiteRatePlanService.js | A Stripe or database failure halfway. | Closed: the webhook answers an error and Stripe retries; nothing is written before the live read, and a failed write leaves the rows as they were. |
| P2 (8/10) | directBookingWebsiteRatePlanService.js | An event for a subscription Stripe does not know (another account or mode) would be retried for days. | Closed: `resource_missing` is logged and answered 200 without a write. |
| P2 (8/10) | directBookingWebsiteRatePlanService.js | The same checkout event twice at the same moment. | Closed: the unique subscription index and the existing race handling keep one row; tested with both deliveries held until both are in flight. |
| P3 (6/10) | directBookingWebsiteRatePlanService.js | A paid checkout whose subscription is still incomplete (3-D Secure, a slow card) now waits for the next subscription event instead of the payment status in the session. | Accepted: the live status decides; `customer.subscription.updated` follows when it becomes active. |

Checks: guards broken on purpose, each turned a test red: 4 of 4 (the invoice read only the basil way, no live fetch, a cancelled subscription not ended, a missing subscription retried). The tests sign real payloads with the Stripe SDK and go through the controller, the real signature check, the service and the repository with an in-memory plan store; only the live subscription read is faked. Web `npm test`: 350 suites and 5296 tests green. Backend `npm test`: 561 suites green; the 5 red ones are red on acceptance locally too.

## Not in scope

- Moving the Stripe endpoint to a newer API version: not needed any more, and a change in Stripe.
- The second subscription check of the checkout PR: it lives in `activateEliteFromSubscription`, which this change calls unchanged.
