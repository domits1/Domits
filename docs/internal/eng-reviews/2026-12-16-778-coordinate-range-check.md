# refactor(propertyhandler): one coordinate range check (#778)

Pull request: #4324
Issue: #778 (related only)
Branch: refactor/778-coordinate-range-check, from acceptance
Result: no blocking findings. Two reviews, one per code commit, each on the staged diff.

Follow-up to Karim's review of #4269.

```
toExactCoordinates ───────┐
                          ├──▶ toValidCoordinates (util/coordinateRange.js)
toApproximateCoordinates ─┘         │
                                    ├─ not a finite number ─▶ null
                                    ├─ outside ±90 / ±180 ──▶ null
                                    └─ valid ───────────────▶ { latitude, longitude }
                                                                   │
                      approximate: round to 2 decimals ◀───────────┤
                      exact: add 0 (no -0)             ◀───────────┘
```

## What changed

| Commit | What |
|---|---|
| refactor | The ±90 / ±180 rule and the parse to a finite number were copied in `approximateCoordinates.js` and `exactCoordinates.js`. Both now call `toValidCoordinates`. |
| test | 90.001, -90.001, 180.001 and -180.001 join the out-of-range cases. |
| docs | This review, and three lines of the table in the 2026-12-14 review corrected. |

## Decisions

- **The helper returns the parsed point or null.** Each caller keeps its own output step (round, or add 0) and its own `NO_COORDINATES`, because they return a fresh copy each time.
- **The range is checked on the raw value, before rounding.** 90.001 rounds to 90.00, which is in range. Rounding first would not publish a bad point, but it would make corrupt data look valid: a stored value just past the limit (up to 90.004 or 180.004, at two decimals) would round onto the limit, pass the check and be published as if it were good, and nobody would see that the stored value was wrong. A value further out, such as 95, is still rejected either way. The comment in `coordinateRange.js` says this, and the new tests enforce it.
- **No behaviour change in the refactor.** Old and new outputs were compared for 1024 pairs of null, undefined, `""`, `"  "`, NaN, ±Infinity, text, numeric strings, ±90, ±180, 90.001, out of range, -0, booleans, arrays and objects. No differences. The existing tests pass unchanged.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P5 (6/10) | `coordinateRange.js`, comment above `toValidCoordinates` | The comment asks callers to pass raw values, but nothing enforces it. | Accepted. The new tests fail if the order is swapped in `toApproximateCoordinates`. |

## Correction to the 2026-12-14 review (Karim, #4269)

The failure table said "City map, no circle". The component keeps the default circle on the city map: `locationSection.js` always renders the overlay, `listingDetails.scss` gives it a 180 px circle, and the web test "uses the city and the unchanged circle" checks it. Only the circle sized to the point is missing. The three rows that end on the city map now say "City map, default circle".

## Failure modes

| Failure | Test | Handling | Visible |
|---|---|---|---|
| Stored point of 90.001 or 180.001 | Yes, four new cases | Null, because the range is checked before rounding | City map, default circle |
| Rounding moved before the range check | Yes, the same four fail | n/a | n/a |
| Stored point outside ±90 / ±180, or not a number | Yes, existing | Null | City map, default circle |

## Tests and mutation check

- `approximateCoordinates.test.js`: 28 tests, 4 new.
- Mutation check, reverted from a backup: in `toApproximateCoordinates`, round each finite value before calling `toValidCoordinates`. The 4 new tests failed and the other 24 passed.
- Baselines before the first change: PropertyHandler has 3 failing suites already on acceptance (`builder-unit-unhappy-path`, `end-to-end`, `websiteSitePropertySnapshots.repository`). The full backend run has 36 failing suites on acceptance. That list is the baseline, and after each code commit it had no new entries. The causes of those 36 were not examined here.
- No web files changed, so the web suite was not run.

## Not in scope: known follow-up

From Karim on #4269: **two saves of one listing at the same moment with different addresses.** `updatePropertyLocationById` reads the stored row before it calls the geocoder, and the update comes after. Two saves racing can each compare their address against a row that the other is about to change. The worst result is a missing point, or a point that is one save behind, until the next save.

It is rare because it needs two saves of the same listing within the length of one geocoder call, with different addresses. That means two tabs, or a host and a co-host, saving different addresses together. The next save repairs it, and it can only hide a point or show an older one. Fixing it needs one transaction around the read, the geocode call and the write, and a transaction should not stay open during an external HTTP call. Left as it is, and still the P5 (4/10) finding in the 2026-12-14 review.

Also still open: logging of stored points outside the valid range, and skipping the geocode call when the address did not change.
