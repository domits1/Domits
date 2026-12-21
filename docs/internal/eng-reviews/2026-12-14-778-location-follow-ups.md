# fix(listing): location follow-ups for the approximate guest map (#778)

Pull request: #4269
Issue: #778 (related only, the backfill and the host-side map are still open there)
Reviewed commit: 4d8837831
Result: no blocking findings

Review follow-ups from Karim and Enes on #4257 (public location with rounded coordinates) and #4260 (guest map centred on the approximate area). Both are merged.

```
host saves address
      ▼
geocodeAddress ──▶ point found ───────────────────────▶ store the new point
      │
      └─▶ nothing found ─┬─ address changed ──▶ store null  ──▶ guest map falls back to the city
                         └─ address same ─────▶ keep point

stored point ──▶ toApproximateCoordinates ──┬─ outside ±90 / ±180 ─▶ null (city)
                                            └─ valid ─▶ 2 decimals ─▶ API ─▶ buildCoordinateMapUrl (2 decimals again)
```

## Decisions

- **Clear the point when the address changed and geocoding found nothing (Karim).** The rounded point is public. Keeping the old point next to a new address shows the new city with a point in the old place. A missing point only costs the guest the circle, because the map falls back to the city.
- **"Address changed" compares six stored fields:** `street`, `housenumber`, `housenumberextension`, `postalcode`, `city` and `country`. These are the fields geocoding uses, plus the extension. Both sides are trimmed, lower-cased and read as text, so `""` and a missing extension, `11` and `"11"`, and `Phuket` and `PHUKET` are the same. With no stored row the address counts as changed. The stored row is read in the repository, because the service only has the mapped public location, which has no street or house number.
- **Without a change, a failed geocode keeps the old point.** The address is the same, so the point is still right, and a temporary geocoder failure must not remove it.
- **A point outside the globe gives null.** Latitude beyond ±90 or longitude beyond ±180 is corrupt data. Rounding it published a point that is not on the map. The limits are the same as `hasValidCoordinates` on the web. The checks are on the raw value, and ±90 and ±180 stay valid.
- **The map url rounds again.** The API already rounds. The web helper still rounds to two decimals, so the map stays approximate if the API ever returns more digits. The rounding helper exists on both sides because backend and web are separate packages.
- **The privacy tests use a distinctive address.** The old fixture house number `"1"` also matched the zoom parameter, so it could not fail. The tests now use `4711`, `zwart` and `1012AB`, for both the city map and the coordinate map.
- **The test "never the exact one" is renamed** to what it checks: at most two decimals. A stored point can already have two decimals, so the old name claimed more than the test proved.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P4 (9/10) | `propertyLocationRepository.js`, `else if (hasAddressChanged(stored, location))` | A temporary geocoder failure (for example Nominatim answering 429) after an address change also clears the point. Integrations that need coordinates, such as PriceLabs, use their dummy location until the next save. | Accepted. A wrong public point is worse than a missing one. |
| P5 (4/10) | `updatePropertyLocationById`, the read and the write | The read of the stored row and the update are not in one transaction. Two saves of one listing at the same moment could compare against a row that is changing. The worst result is a missing point or a point one save behind. | Accepted. |
| P5 (5/10) | `approximateCoordinates.js`, the range check | A stored point outside the range is hidden from guests without a log line. | Accepted. Follow-up if bad rows turn up. |
| P5 (6/10) | web `roundCoordinate` and backend `roundCoordinate` | The same helper in two packages. | Accepted, they cannot share a file. Each has tests. |
| P5 (6/10) | `getGuestMap` | The circle size uses the unrounded latitude, and the centre uses the rounded one. The difference is below 1 px at zoom 13. | Accepted. |

## Failure modes

| Failure | Test | Handling | Visible |
|---|---|---|---|
| Address changed, geocoder finds nothing | Yes | Point set to null | City map, default circle (not sized to the point) |
| Address same, geocoder finds nothing | Yes | Old point kept | Same map as before |
| No stored row | Yes | Counts as changed, point null | City map, default circle |
| Stored latitude 95 | Yes | `toApproximateCoordinates` gives null | City map, default circle |
| API sends 7 decimals | Yes | Url rounds to 2 | Same map |
| House number or postal code in a map url | Yes | None, the test fails | n/a |

## Tests

- `propertyLocationRepository.updateCoordinates.test.js` (15): the four combinations of changed and geocoded, a change in each of the six fields, and the differences that must not count (case, spaces, number or text, missing extension).
- `approximateCoordinates.test.js`: five out-of-range cases, the limits, a property test that anything outside the range gives null, and the mapping of a stored row.
- `approximateMapArea.test.js` and `locationSection.approximateArea.test.js`: the rounded url and the distinctive address.

Mutation checks, each reverted:
- the "changed" condition forced to false: 8 tests failed
- the range check removed: 7 tests failed
- the url rounding removed: 3 tests failed
- house number and extension added to the city query: 8 tests failed

Baselines before the first change: backend 39 suites already failing on acceptance (missing modules and live-database tests; the PropertyHandler ones are `builder-unit-unhappy-path`, `directBookingWebsiteSiteRepository.inactiveProperties`, `end-to-end` and `websiteSitePropertySnapshots.repository`), web `panoramaElitePagesPin`. The load flakes (`websiteEditorPageSiteProperties`, `siteHostRouting`, `QuoteAvailabilitySection`, `eliteSitePropertyRequestPage`, `propertyService.create`, `siteMinderAvailabilityWorker`) pass when run alone.

## Not in scope: follow-ups

From Karim on #4260:

- **Mobile cut-off.** The mobile map box is 220 px high and the circle is shifted 35 px down, so from about 60 degrees north the bottom of the circle is cut off by a few pixels.
- **Pole cap.** Near the poles the 300 px cap makes the circle smaller than the rounded cell. The test there only checks the cap, not the coverage.
- **No city and no country.** A listing with coordinates but no city and no country still shows "location unavailable".
- **The 35 px in the scss** depends on the 70 px oversize of the iframe. A shared variable would keep them together.

Other:

- **Backfill** of properties without coordinates (still open in #778).
- **Host-side map** (`HostPropertyTabContent.js`, still open in #778).
- **Logging** stored points outside the valid range.
- **Skipping the geocode call** when the address did not change.
