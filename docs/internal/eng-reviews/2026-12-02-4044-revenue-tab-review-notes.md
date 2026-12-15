# fix(hostdashboard): address the review notes on the revenue page (#4044)

Pull request: #<number>
Issue: #4044
Reviewed commit: f95976979
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (4/10) | frontend/web/src/features/hostdashboard/HostPayments.test.js, `jest.advanceTimersByTime(30000)` | The number repeats `POLL_MS`, which is not exported. | Accepted, because if `POLL_MS` changes the test fails on the fetch count, so it breaks loudly and not silently. |

The checks the review made:

- The new test "keeps the figures on screen when a background refresh fails" goes red when the silent-refresh handling in `HostPayments.js` is changed to show the error (`isMountedRef.current && !silent`). It checks that two fetches happened, that the euro figure is still on screen and that no error text appears.
- `jest.useRealTimers()` is now in an `afterEach` inside the only `describe` of the file, so it covers every test.
- In `HostPayments.js` the diff only removes the two comment lines above `if (kpiAll == null)`. There is no behaviour change.

## Not in scope

- Exporting `POLL_MS` so the code and the tests share one number.
- Skipping the refresh while the tab is hidden. The interval already does this (`if (!document.hidden)`).
- The unused `getPropertyCount` in `HostRevenueService`. It is not part of these review notes.
