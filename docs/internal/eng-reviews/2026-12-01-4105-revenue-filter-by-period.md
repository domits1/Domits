# fix(revenue): filter the Stripe revenue by period (#4105)

Pull request: #<number>
Issue: #4105
Reviewed commit: 92979c7a1 (and 1a7ce3756)
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (5/10) | backend/functions/Alessio-Revenue/business/service/paymentService.js, `for await (const tr of this.stripe.transfers.list(params))` | With no range (`start` and `end` both null) the loop pages through every transfer the host ever had, with no cap. | Accepted, because every caller in the repo passes a `filterType`, so only a direct API call without one reaches it. A cap can follow if it ever matters. |
| P3 (6/10) | same file, `const appFee = charge.application_fee;` | The unguarded access is unchanged: one transfer with no source charge makes the revenue call fail. | Accepted, because it is not part of this fix. It is listed as a separate item in #4105. |

The checks the review made:

- The month buckets and the booked-nights ranges both use the server's local time, which is UTC on Lambda, so they agree.
- A monthly call now asks Stripe for that month's transfers instead of the last 100, so it fetches fewer. `monthlyTrend` makes one Stripe call for the whole year.
- `getTotalHostRevenue` keeps its return shape, and the existing service tests that call it pass unchanged. It had no tests of its own before; `paymentService.test.js` is new.

## Not in scope

- Whether "revenue" should follow the transfer date or the stay date is a product decision. This change keeps what the code already summed (Stripe transfers) and filters it by the transfer's `created` date. The assumption is written in #4105.
- `getKpiMetric` still calls Stripe for metrics that do not need revenue, such as `ratesApi`. That was already so.
- Checking the numbers against real Stripe data. There are no Stripe credentials on the development machine, so this has to be checked on acceptance after the deploy.
