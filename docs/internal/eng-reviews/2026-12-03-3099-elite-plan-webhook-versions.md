# #3099 Read the subscription live in the website plan webhook, whatever the endpoint API version

Branch: `elite-checkout-webhook-versions`, from `acceptance`. Issue: #3099. Reviewed commits: fa1c47c2b, and after the review of 4 December 10dba672a, 0f1aadc09, 8472af22e, fbe516d08, ba5814a46, ca0186f86 and e18965284, each before it was made. Result: no blocking findings.

The live Stripe webhook endpoint for `/property/website/rate-plan/webhook` is on API version 2023-10-16, while the code read the basil shape. On 2023-10-16 a failed invoice has `subscription` at the top and no `parent`, so `invoice.payment_failed` was ignored without a trace. Every event also wrote the status and dates of its own payload, so an old event could set an old status.

```
signed event (constructEvent, real signature check)
  ├─ not one of the four events ─────────────────────────────▶ 200 { received: true }, nothing written
  ▼
subscription id only:
  checkout.session.completed      session.subscription (mode subscription)
  customer.subscription.updated   subscription.id
  customer.subscription.deleted   subscription.id
  invoice.payment_failed          invoice.subscription (2023-10-16) or invoice.parent.subscription_details.subscription (basil)
  ├─ none ───────────────────────────────────────────────────▶ 200, nothing written
  ▼
plan row by subscription id, time of the read, then stripe.subscriptions.retrieve(id), basil shape from the SDK
  ├─ Stripe error other than resource_missing ───────────────▶ error answer, Stripe retries, nothing written
  ▼
known subscription (a plan row has its id), whatever its metadata:
  ├─ canceled, or resource_missing (logged) ─▶ Elite ends at ended_at (or now), Essentials starts
  └─ otherwise ─▶ the row takes the live status and end date, only when this read is newer:
                  WHERE updated_at < read time, and updated_at becomes the read time
unknown subscription:
  ├─ canceled, or resource_missing (logged) ─▶ 200, nothing written
  ├─ no account in the live metadata (or the session's, for checkout) ─▶ 200, logged
  ├─ no item with DIRECT_BOOKING_WEBSITE_ELITE_PRICE_ID, or a customer that is neither on the
  │  account's latest plan row nor has metadata domitsWebsiteAccountId = account ─▶ 200, logged
  └─ otherwise ─▶ a paid Elite starts, then one more live read: canceled or missing ─▶ Elite ends
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | directBookingWebsiteRatePlanService.js | `invoice.payment_failed` on a 2023-10-16 endpoint found no subscription and did nothing. | Fixed: `readEventSubscriptionId` reads `invoice.subscription` and falls back to the basil `parent.subscription_details.subscription`; tested on both shapes. |
| P1 (9/10) | directBookingWebsiteRatePlanService.js | `customer.subscription.updated` and `invoice.payment_failed` wrote the status of the event, so a late event could set an old status, and a failed invoice whose retry already succeeded set PAST_DUE. | Fixed: all four events fetch the subscription live before any write; status and dates come only from it. A test sends a payload that says the opposite of the live subscription. |
| P2 (9/10) | directBookingWebsiteRatePlanService.js | A Stripe or database failure halfway. | Closed: the webhook answers an error and Stripe retries; nothing is written before the live read, and a failed write leaves the rows as they were. When the read after starting Elite fails, Elite is already saved; the retry finds it as a known subscription and reads again, which a test covers with a canceled subscription. |
| P2 (8/10) | directBookingWebsiteRatePlanService.js | An event for a subscription Stripe does not know (another account or mode) would be retried for days. | Closed: `resource_missing` is logged and answered 200; it writes nothing unless the plan table knows the subscription (see below). |
| P1 (9/10) | directBookingWebsiteRatePlanService.js | Review of 4 December: a cancellation was skipped when the live subscription had no account in its metadata, and `resource_missing` kept a paid row we know. | Fixed: the subscription is looked up in the plan table first; a known one that is canceled or missing in Stripe ends Elite. |
| P1 (9/10) | directBookingWebsiteRatePlanService.js | Review of 4 December: a new subscription could fall back to the checkout metadata and start Elite without checking its customer or price, also for another product on the shared Stripe account. | Fixed: a new subscription needs the Elite price and a customer of the account (plan row, or `domitsWebsiteAccountId` on the Stripe customer); otherwise 200 and a log line. The customer metadata is written by #4141: on this branch alone a first real checkout would be ignored, so the checkout goes on only after #4141 is on acceptance. |
| P1 (9/10) | directBookingWebsiteRatePlanRepository.js | Review of 4 December: an older live read could overwrite a newer status when two handlers finished in reverse order. | Fixed: the write is conditional on the read time, tested with two reads that commit in reverse order. The read time is kept in `updated_at`, not in a new column: a new column needs a migration on test and production before the deploy, or every plan read fails. |
| P2 (8/10) | directBookingWebsiteRatePlanService.js | A checkout handler that read before a cancellation and writes after the cancellation handler found no row left Elite on. The portal cancels at the end of the period, so this needs an immediate cancellation from the Stripe dashboard or the API. | Fixed: after an activation the subscription is read live once more and Elite ends when it is canceled or missing; tested with the deletion handled while the checkout waits on its read. Unknown subscriptions still get 200. |
| P1 (8/10) | directBookingWebsiteRatePlanService.js | Second review: an older delivery that read an incomplete subscription could finish after a newer one started Elite and write INCOMPLETE over it; the same older write could drop a cancellation at the end of the period. | Fixed: a row that appeared since the lookup is written only when this read is newer, and a new row gets the read time as `updated_at`, so reads are compared with reads; two tests cover both orders. |
| P3 (7/10) | directBookingWebsiteStripeRepository.js | A deleted Stripe customer makes the customer read fail, so Stripe retries that event for days. | Accepted: rare, and nothing is written. |
| P2 (8/10) | directBookingWebsiteRatePlanService.js | The same checkout event twice at the same moment. | Closed: the unique subscription index and the existing race handling keep one row; tested with both deliveries held until both are in flight. |
| P3 (6/10) | directBookingWebsiteRatePlanService.js | A paid checkout whose subscription is still incomplete (3-D Secure, a slow card) now waits for the next subscription event instead of the payment status in the session. | Accepted: the live status decides; `customer.subscription.updated` follows when it becomes active. |
| P3 (5/10) | directBookingWebsiteRatePlanService.js | Review of 6 December: two first deliveries that saw different live states, or two reads in the same millisecond, can leave the older state on the row (for example no scheduled end date). | Accepted: every change at Stripe sends a new event, whose handler starts after the change, reads the newer state and wins; access still ends at the deletion event. |

Checks: guards broken on purpose, each turned a test red: 4 of 4 (the invoice read only the basil way, no live fetch, a cancelled subscription not ended, a missing subscription retried). The tests sign real payloads with the Stripe SDK and go through the controller, the real signature check, the service and the repository with an in-memory plan store; only the live subscription and customer reads are faked. Web `npm test`: 355 suites and 5350 tests green. Backend `npm test`: 572 suites green; the 5 red ones are red on acceptance locally too.

## Not in scope

- Moving the Stripe endpoint to a newer API version: not needed any more, and a change in Stripe.
- The second subscription check of the checkout PR: it lives in `activateEliteFromSubscription`, which this change calls unchanged.
- The key `domitsWebsiteAccountId` is a literal here and a constant in #4141: join them once both are merged.
