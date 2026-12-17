# feat(hostdashboard): load the revenue chart with one monthlyTrend request

Pull request: #<number>
Issue: #4044
Reviewed commit: 944209ab2
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (6/10) | frontend/web/src/features/hostdashboard/HostRevenueCards/MonthlyComparison.jsx | After a failed trend request the chart keeps showing "Failed to fetch monthly trend" until the page is reloaded, because the effect does not run again. | Accepted, because the old code behaved the same way and this change does not touch it. |

The checks the review made:

- `readKpiBody` behaves like the code it replaced in every branch: a failed request, a body that is not JSON, a double-wrapped body that is not JSON, a JSON `null` body and a valid body. The seven existing `fetchAll` tests pass unchanged (commit af0ce1652).
- The chart matches months with `entry.month === monthIndex + 1`. The backend sends `month: monthIndex + 1` as a number (`backend/functions/Alessio-Revenue/business/service/service.js:214`) and its test checks `[1, 2, ... 12]`. A month missing from the answer counts as 0, and a test covers that.
- A failed request, or an answer without a `months` list, now shows an error. Before, one failed month showed up as a zero in the chart.

## Not in scope

- ADR and RevPAR per month are all-time Stripe revenue divided by that month's booked nights, because `PaymentsService.getTotalHostRevenue` ignores the date range. Those two chart lines are wrong with or without this change. This was read from the code and not checked against real data. It needs its own issue and a decision on what "revenue" means per month.
- The `monthlyTrend` route runs 36 database queries per request. That was reviewed in #4081.
- Hiding the ADR and RevPAR lines until the revenue figure is fixed is a product decision.
