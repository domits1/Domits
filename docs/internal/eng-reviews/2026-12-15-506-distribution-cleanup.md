# fix(distribution): small leftovers from the review of #4262 (#506)

Pull request: not opened yet
Issue: #506
Related: #4262 (review points), #4238 (the unlock, merged)
Reviewed commit: `92adac754`
Result: no blocking findings

Leftover points from the review of the Distribution tab. Nothing a host sees changes; the only code removed is a branch that could not run.

```
disconnectChannel (before)                       disconnectChannel (after)
chooseDisconnectChannel({ available, useReal })  USE_REAL_HOST_DISTRIBUTION_API
  ├─ !available ─▶ disconnectUnavailable (dead)    ├─ true  ─▶ realApi.disconnectChannel
  ├─ useReal    ─▶ realApi.disconnectChannel       └─ false ─▶ mockDisconnectChannel
  └─ else       ─▶ mockDisconnectChannel
```

## What changed

1. **Test (`c8b377496`).** The "no id" test asserted the unidentified note against the whole page. It now asserts it inside the Booking.com card with `within(cardFor("Booking.com"))`.
2. **Refactor (`efc85755b`).** `DISCONNECT_AVAILABLE` is removed. Turning off has been live since #4238, so the flag was always `true` and its "not available" branch could not run. Gone with it: `disconnectUnavailable`, `chooseDisconnectChannel`, the `DISCONNECT_AVAILABLE &&` in `PlatformCardsSection`, and the tests and assertions that only covered the dead branch. The mock-or-real switch (`REACT_APP_REAL_DISTRIBUTION`) stays, written like the other four exports. The `turnOffEnabled` prop stays: it still carries the "channel has an id" rule.
3. **Comments (`92adac754`).** The comment above `STATE_DESCRIPTIONS` said states with a note have no sentence; a live or syncing channel without an id has both. It now names the three states left out on purpose. The comment above the unidentified check only restated the next line and pointed at another file, so it is removed.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P5 (9/10) | `hostDistributionApi.js:363` | Removing the flag removes a one-line kill switch for turning off. It was a constant, not an environment variable, so using it already meant a code change and a deploy. | Accepted. Reverting `efc85755b` restores it. Called out in the pull request description so reviewers can object. |
| P5 (8/10) | `PlatformCard.test.js` | One test was deleted because its only unique assertion was the absence of the dead text; the disabled switch it also checked is covered by "keeps a switch that is on disabled by default". | No change. |

## Tests

Mutation check for the `within()` assertion: with the unidentified note moved to the Airbnb card, the scoped assertion fails ("Unable to find an element with the text"), where the old whole-page one passed. Run on a copy and restored from a backup.

Removed with the dead branch: the `chooseDisconnectChannel` tests, the "is available" test, and two assertions that the text "Turning off isn't available yet." is absent. The two `disconnectChannel` tests (real route, mock) stay.

Distribution folder: 788 tests pass in 41 suites (794 before). Full web suite: only `panoramaElitePagesPin` and `websiteEditorPageSiteProperties` fail, as in the baseline.

## Failure modes

| Failure | Test | Handling | Visible |
|---|---|---|---|
| On channel with no id | Yes | Switch stays locked, note shown | Unchanged |
| Real disconnect route fails | Yes (existing) | Unchanged | Unchanged |

## Not in scope

- The older eng-review documents that name `DISCONNECT_AVAILABLE`: they describe their own time and are left as they are.
- A shared helper for the "channel has an id" rule, see the P4 finding in `2026-12-11-506-unlock-follow-ups.md`.
