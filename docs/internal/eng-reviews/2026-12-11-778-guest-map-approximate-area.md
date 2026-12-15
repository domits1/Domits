# feat(listing): centre the guest map on the approximate area (#778)

Pull request: #4260
Issue: #778
Depends on: backend pull request #4257 (public location with rounded `latitude` and `longitude`). This change works before it is merged: without coordinates the map keeps the city query.
Reviewed commit: `703630732`
Result: no blocking findings; one assumption needs a manual check (below)

The guest map centred on the city because it only had `city` and `country`. With valid coordinates it now centres on the rounded point and shows the area as a circle, never a pin (Enes: a pin suggests the exact spot).

```
property.location {city, country, latitude, longitude}
        ▼  (normalizeListingProperty spreads ...property, so the keys survive)
LocationSection ──▶ getGuestMap
                      ├─ both numbers, in range ──▶ ll=lat,lng  z=13  + circle (px from latitude)
                      └─ anything else ───────────▶ q=city, country  z=14  + today's circle
```

## Decisions

- **Google embed with `ll`, no `q`.** `q=lat,lng` shows a red pin. `ll` only sets the centre. No new dependency: `@react-google-maps/api` is in `package.json` but unused and needs an API key, and Leaflet is not installed. If `ll` turns out to show a pin, the fallback is an OpenStreetMap `bbox` embed, which has no marker and a known real extent.
- **Valid coordinates are numbers.** A numeric string counts as invalid, because the backend sends numbers. Latitude must be within ±90 and longitude within ±180, and both must be valid or the city is used.
- **Circle of 1.6 km, one constant.** The backend rounds to 2 decimals, so the true point is up to 0.005° from the shown one on each axis, up to about 0.79 km at the equator. A 1 km circle can miss the true point in the cell corners; 1.6 km (`APPROXIMATE_AREA_DIAMETER_METERS`) covers the whole cell at any latitude. The first plan said "about 1 km"; Enes chose 1.6 km and is asked to confirm in the pull request.
- **Zoom 13.** At zoom 13 the circle fits the 220 px mobile map. The size in pixels follows the latitude (`156543 × cos(lat) / 2^13` metres per pixel): about 136 px at 52°N, 84 px at the equator, 167 px at 60°N, capped at 300 px.
- **The circle is shifted by 35 px for coordinates only.** The iframe is `calc(100% + 70px)` wide and tall inside a clipped shell, so the map centre is 35 px right and down of the shell centre. The fallback circle is unchanged.
- **No address fields in the query.** Only coordinates, or city and country.
- **The point can be a postal-code centre (Enes).** When geocoding could not find the street address, it falls back to the postal code (`geocoding.js`, the coarse retry). The stored point is then the centre of the postal code area, so the circle is centred there and may not contain the property. The circle shows the area of the point, not a guarantee about the property.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (5/10, unverified) | `approximateMapArea.js`, `ll=${latitude},${longitude}` | The no-pin result depends on Google's embed showing no marker for `ll` alone. It cannot be confirmed from the code. | Not blocking. Check by hand before merge: run `npm start`, open a listing whose location has coordinates, confirm there is no red pin and the circle sits on the map centre. Otherwise switch to the OpenStreetMap embed. |
| P4 (8/10) | `listingDetails.scss`, `&--point`, `calc(50% + 35px)` | The 35 px is half of the `calc(100% + 70px)` iframe oversize (`listingDetails.scss:1478-1483`). Changing the oversize makes the circle drift off the point. | Accepted, coordinate case only. |
| P5 (5/10) | `listingDetails.scss`, `map-lock` | The lock divs leave a strip at the top left, so a guest may still zoom with the wheel, and the circle would stop matching the real distance. This lock is older than the change, but the circle now carries meaning. | Accepted, check in the browser at the same time. |
| P5 (8/10) | `approximateMapArea.js`, `MAX_CIRCLE_DIAMETER_PIXELS` | The circle is capped at 300 px near the poles. | Accepted, a test covers the cap. |
| Checked | `listingDetails2.js:153-154` | `normalizeListingProperty` spreads `...property`, so the coordinates reach the component. | No change. |

## Failure modes

| Failure | Test | Handling | Visible |
|---|---|---|---|
| Backend not merged, no coordinates | Yes | City fallback, circle unchanged | Same map as today |
| Coordinates null, NaN, string or out of range | Yes | City fallback | Same |
| Google shows a pin with `ll` | No, needs a browser | None | A pin on the map. Critical gap until the manual check above is done. |
| Guest zooms the map | No | None | The circle no longer matches the distance |

## Tests

`approximateMapArea.test.js` (33 tests) covers coordinate validation, the two URLs, the missing `q` parameter, no street or postal code in either URL, the circle size at several latitudes including negative ones, that the circle covers the whole rounded cell, and the cap. `locationSection.approximateArea.test.js` covers the rendered iframe and circle for coordinates, and the city fallback with the unchanged circle for null, undefined, NaN, invalid strings and numeric strings.

Mutation checks, each reverted: `q=` instead of `ll=` (2 tests failed), swapped latitude and longitude (2), strings and null accepted (7), street in the city query (8), no circle size (2), circle 1000 m (6), latitude ignored in the size (9), latitude check always false (5), circle class dropped (1).

Web suite: the listingdetails tests pass (87). In the full suite `panoramaElitePagesPin` fails as in the baseline; `websiteBuilderAnalyticsSession` and `websiteEditorPageSiteProperties` failed under load and pass when run alone.

## Not in scope

- **Host edit page.** `HostPropertyTabContent.js:480` has a city-only iframe. Follow-up.
- **Backfill** of properties without coordinates (they keep the city map).
- **Website snapshot.**
