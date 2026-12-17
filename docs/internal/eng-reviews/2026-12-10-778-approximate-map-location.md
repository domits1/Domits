# feat(property): approximate location for the guest map (#778)

Pull request: #4257
Issue: #778
Reviewed commit: `fc7c05785` (staged diff before the commit)
Result: no blocking findings

The guest listing map showed the city centre because the public location only had `city` and `country`. The backend already saves `property_location.latitude` and `longitude`, but `mapDatabaseEntryToLocation` dropped them. The public location now carries both, rounded to 2 decimals (about 1 km).

```
DB row (decimal strings)
   ▼
getPropertyLocationById ──▶ mapDatabaseEntryToLocation ──▶ toApproximateCoordinates ──▶ guest JSON
                                                             (Number, finite check, round 2)

getFullPropertyLocationById ──▶ mapDatabaseEntryToFullLocation ──▶ no coordinates (unchanged)
```

## Decisions

- **Rounding, not a seeded offset.** The first proposal was a stable 200 to 500 m offset seeded by the property id. The property id is public and the code is open, so an unsalted seed can be reversed; a safe version needs a secret and a new Lambda environment variable. Rounding throws the exact digits away, needs no secret, and cannot be reversed. Enes chose rounding.
- **Cost of rounding accepted.** The error is up to 0.005 degrees, so the real point can sit near the edge of the area. Properties in the same grid cell share a point. East-west the cell shrinks with latitude (about 0.7 km at 52°N, about 0.55 km at 60°N), so the privacy radius is smaller in the north.
- **The frontend shows a circle, not a pin** (Enes). The circle must not be drawn smaller than about 1 km, or the point would look more exact than it is.
- **Null stays null.** A missing, empty, blank, NaN or non-numeric value on either axis gives `latitude: null, longitude: null`, so the frontend falls back to the city.
- **Only the public mapper changes.** The full address mapper has no coordinates and a test pins that.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P4 (8/10) | `propertyLocationRepository.js:22-27` | The query has no column list, and the model declares `latitude` and `longitude` as `decimal`, so entities carry them as strings. No test goes through the repository with a real entity. If a `.select(...)` without the two columns is added later, coordinates become null silently and the map shows the city. | Accepted. The end-to-end suite needs a live database and is excluded in CI. Check once by hand on a listing that has coordinates. |
| P4 (7/10) | `approximateCoordinates.js:16-18` | 2 decimals is about 1.1 km north-south but less east-west at higher latitudes. | Accepted, as decided. |
| P5 (8/10) | `location.js:6-13` | The public mapper also feeds `createLocation` and the existence check in `updateLocation` (`propertyService.js:985-988`). Both only test truthiness, so nothing changes for them. | No change. |
| P5 (6/10) | `approximateCoordinates.js:5-14` | Out-of-range values such as latitude 200 are rounded, not nulled. The geocoder cannot produce them. | Accepted. |

## Failure modes

| Failure | Test | Handling | Visible |
|---|---|---|---|
| Coordinates missing in the database | Yes | Null, no crash | The frontend falls back to the city |
| Decimal string from the database | Yes | Converted with `Number` | Works |
| Query stops returning the columns | No | Null coordinates | Map shows the city |

## Tests

15 new tests in `backend/test/PropertyHandler/approximateCoordinates.test.js`: rounding, negative values, decimal strings, no negative zero, null cases, a property check (at most 2 decimals and within 0.005 degrees), the public mapper output without the exact digits, null staying null, and the full mapper without coordinate keys. The new `EXACT_LOCATION_ROW` fixture sits in `support/publicLocation.js`; `FULL_LOCATION` is unchanged.

Mutation checks, each reverted afterwards: exact values (6 tests failed), 4 decimals (6), zero instead of null (8), the full mapper passing coordinates through (1), the public mapper without coordinates (2), an empty string read as zero (2).

Full backend suite before and after: the same 32 failing suites (missing packages and AWS access), 15 more passing tests. In `test/PropertyHandler` the same 2 suites fail both times: `builder-unit-unhappy-path.test.js` and `websiteSitePropertySnapshots.repository.test.js`.

## Not in scope

- **Website snapshot view.** `toPublicWebsitePropertySnapshotView` still keeps only `country` and `city`. Website visitors get no coordinates.
- **Backfill.** Properties saved before geocoding existed, or where geocoding failed, have null coordinates and keep showing the city. A separate issue later; Enes needs the same backfill for the timezone check.
- **Guests with a booking.** A guest whose booking is `paid`, `inquiry` or `awaiting payment` gets the full address from `getFullPropertyByBookingId` (`propertyService.js:71`, `:645-655`). Left as is. For Enes to confirm this is intended. The exact coordinates are not part of that response.
- **Frontend.** The map change is a separate pull request.
