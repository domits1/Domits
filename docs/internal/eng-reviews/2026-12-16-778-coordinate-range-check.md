# refactor(propertyhandler): one coordinate range check (#778)

Pull request: #4324
Issue: #778 (related only)
Branch: refactor/778-coordinate-range-check, from acceptance
Result: no blocking findings. Each commit was reviewed on its staged diff.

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
| docs | Karim's review on #4324: the sentence on why the range is checked before rounding, and the comment in `coordinateRange.js`. |
| refactor | `isValidPoint` in `backend/scripts/lib/propertyCoordinatesBackfill.js` asks `toValidCoordinates` for the range. The script's own copy of 90 and 180 is gone. |

## Decisions

- **The helper returns the parsed point or null.** Each caller keeps its own output step (round, or add 0) and its own `NO_COORDINATES`, because they return a fresh copy each time.
- **The range is checked on the raw value, before rounding.** 90.001 rounds to 90.00, which is in range. Rounding first would not publish a bad point, but it would make corrupt data look valid: a stored value just past the limit (up to 90.004 or 180.004, at two decimals) would round onto the limit, pass the check and be published as if it were good, and nobody would see that the stored value was wrong. A value further out, such as 95, is still rejected either way. The comment in `coordinateRange.js` says this, and the new tests enforce it.
- **No behaviour change in the refactor.** Old and new outputs were compared for 1024 pairs of null, undefined, `""`, `"  "`, NaN, ±Infinity, text, numeric strings, ±90, ±180, 90.001, out of range, -0, booleans, arrays and objects. No differences. The existing tests pass unchanged.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P5 (6/10) | `coordinateRange.js`, comment above `toValidCoordinates` | The comment asks callers to pass raw values, but nothing enforces it. | Accepted. The new tests fail if the order is swapped in `toApproximateCoordinates`. |
| P4 (8/10) | `propertyCoordinatesBackfill.js`, `isValidPoint` | The `typeof number` guard is still the script's own rule and is not shared. | Accepted. `toValidCoordinates` would turn the string "7.88" into a valid point, and the existing test rejects it. A string from the geocoder means it is broken. |
| P4 (9/10) | This review, first draft of the corrected sentence | Said any value outside ±90 / ±180 would pass if rounded first. At two decimals only a value up to 0.005 past the limit does. | Fixed before the commit. |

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

## Karim's review on #4324 (no blocking points)

1. **The sentence on rounding was wrong.** It said rounding first "would publish a point that is outside the globe". 90.001 would be published as 90.00, which is on the globe. The real problem is that corrupt data would look valid. The sentence under Decisions and the comment above `toValidCoordinates` now say that. At two decimals only a stored value up to 0.005 past the limit is hidden this way. A value like 95 is rejected either way.
2. **The backfill script had its own copy of 90 and 180.** Scripts already import code from `functions/PropertyHandler` with a relative path (`backfill-property-coordinates.mjs` imports `geocoding.js`), and `coordinateRange.js` has no imports. So the change was small and is done in this PR. `isValidPoint` now calls `toValidCoordinates` and keeps a `typeof number` guard. A plain swap was not possible: `toValidCoordinates` accepts numeric strings, booleans and one-item arrays, and the existing `isValidPoint` test rejects `{ latitude: "7.88" }`. The copy of the limits and `isInRange` are removed.
   - Old and new `isValidPoint` were compared, with the old file kept as a backup, over 965 inputs: null, undefined, empty and blank text, numeric strings, NaN, ±Infinity, -0, ±90, ±180, 90.001, 95, 1e308, booleans, arrays, objects, `Number` objects, and objects with a missing key. No differences.
   - `test/scripts`: 86 tests pass, with no test changed.

## Baselines for this round

After merging `origin/acceptance` (144 commits, none in `backend/scripts`, `PropertyHandler` or their tests): PropertyHandler and `test/scripts` have the same 3 failing suites as before (`builder-unit-unhappy-path`, `end-to-end`, `websiteSitePropertySnapshots.repository`). The full backend run has 36 failing suites. After each code commit the list of failing suites was identical to that baseline. The causes of the 36 were not examined here.

## Not in scope: known follow-up

From Karim on #4269: **two saves of one listing at the same moment with different addresses.** `updatePropertyLocationById` reads the stored row before it calls the geocoder, and the update comes after. Two saves racing can each compare their address against a row that the other is about to change. The worst result is a missing point, or a point that is one save behind, until the next save.

It is rare because it needs two saves of the same listing within the length of one geocoder call, with different addresses. That means two tabs, or a host and a co-host, saving different addresses together. The next save repairs it, and it can only hide a point or show an older one. Fixing it needs one transaction around the read, the geocode call and the write, and a transaction should not stay open during an external HTTP call. Left as it is, and still the P5 (4/10) finding in the 2026-12-14 review.

Also still open: logging of stored points outside the valid range, and skipping the geocode call when the address did not change.
