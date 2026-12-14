# feat(scripts): backfill the coordinates of old listings (#778)

Pull request: not opened yet
Issue: #778 (related only)
Reviewed commit: b48abadd5
Result: no blocking findings

Old listings have no `latitude` and `longitude` in `main.property_location`: the row was created before migration `20260603_property_location_latlon`, or geocoding failed. Some properties have no location row at all (for example Villa Malee). The guest map then falls back to the city, and the timezone check needs a point.

This is a one-off script that Enes (who has database access) runs by hand. **Nothing runs it automatically.** There is no Lambda trigger, no migration and no npm script.

```
property_location rows            geocodeAddress             property_location
latitude or longitude null  ──▶  (1 request/second,  ──▶    UPDATE ... WHERE property_id = :id
with an address                    stops on 429/403)          AND latitude IS NULL AND longitude IS NULL
        │                                                              ▲
        └── only one of the two set ──▶ reported, never written        │
                                                       dry run: stops here, nothing is written

property without a location row ──▶ listed (id, title, status), never geocoded
```

## How to run it

From `backend/` of a clean checkout of `acceptance` (after this is merged), with `npm ci` done and AWS credentials for region `eu-north-1` that can read SSM and sign a DSQL token. `TEST` must not be set, because `TEST=true` selects the `test` schema. The first line of the output prints `schema=...`: check that it says the schema you mean.

```
node scripts/backfill-property-coordinates.mjs --limit 10            # dry run, writes nothing
node scripts/backfill-property-coordinates.mjs --commit --limit 10   # writes
```

| Argument | Meaning |
|---|---|
| (none) | Dry run. It does ask Nominatim, because "what would change" needs the point. It writes nothing and ends with `Nothing was written.` |
| `--commit` | Write. Same flag name as the other backfills. |
| `--limit <n>` | At most `n` rows in this run. |
| `--after <property_id>` | Continue after this id. The report prints the exact arguments to use. |
| anything else | An error before the database is opened. A mistyped `--apply` cannot become a silent dry run. |

Suggested order:
1. Count first: `SELECT count(*) FROM main.property_location WHERE latitude IS NULL OR longitude IS NULL;`
2. Dry run with `--limit 10`, and read the points.
3. The same with `--commit --limit 10`. Check a few on a map.
4. Larger batches, using the `--after` the report prints. A run takes about 1.1 seconds per row, and about 2.2 seconds when the street is not found and the postal-code retry runs. 300 rows is about 6 to 11 minutes.
5. Count again. Rows that Nominatim cannot find stay null. That is expected.

Reading the report:

```
Finished commit. checked=10 geocoded=8 written=8 notFound=2 skipped=0 requestErrors=0 noLocationRow=3
```

| Field | Meaning |
|---|---|
| `checked` | Rows handled in this run |
| `geocoded` | A valid point was found. In a dry run this is "would write". |
| `written` | Rows written (commit only) |
| `notFound` | Nominatim found nothing, or the answer was outside ±90 / ±180. The row stays null. |
| `skipped` | Only one of latitude and longitude was set, there was no address, or the row got a point while the script ran |
| `requestErrors` | Requests that failed (HTTP 5xx or network). A high `notFound` together with these means a bad network moment, not missing addresses. |
| `noLocationRow` | Properties without a location row, listed as `no location row: <id> "<title>" (<status>)`. Only the first batch (a run without `--after`) lists them. |

The no-row properties are only listed. There is no address to geocode, so the host has to save the address again. Check the status first: a draft without an address is normal.

The output has the property id, the city and country and the exact point for every row, and no street or house number. Keep it out of shared channels and issues.

If the script stops with an error after some writes, the last printed `written` line is where it got to. Run it again: the guard makes that safe.

## Decisions

- **Dry run is the default and `--commit` writes**, like `backfill-destinations.mjs` and the booking-money backfills. The repo has one convention.
- **Never overwrite a point.** Two layers: a row that has both values is never sent to the geocoder, and the update itself says `WHERE property_id = :id AND latitude IS NULL AND longitude IS NULL`. A row counts as written only if the update changed a row. If a host saved the address after the script selected the row, the update changes nothing and the row counts as skipped.
- **A half point is reported and skipped.** One value without the other is corrupt. Filling the other half would overwrite a value, so it is left for a person to look at (decided in the plan for this change).
- **A point outside ±90 / ±180 counts as not found.** It is never written. The same limits as the public mapping.
- **The throttle wraps `fetch` inside the script.** `geocodeAddress` retries with a coarser query inside one call (`geocoding.js`, the `coarse` branch), so one row can send two requests in a row, and a pause between rows would not keep the one-request-per-second rule. The script replaces the global `fetch` for its own run with a version that waits at least 1.1 seconds between any two requests, and restores it afterwards. `geocodeAddress` is not changed, because every property save uses it. The User-Agent is the one `geocodeAddress` already sets.
- **A 429 or 403 stops the run.** `geocodeAddress` swallows errors and answers null, so without this every row after a block would be counted as "not found". The wrapper sees the status, and the loop stops before counting that row, prints the cursor and exits with code 1. Wait, then continue.
- **A cursor (`--after`) is needed for batches.** Rows that cannot be found stay null and are selected again, so with `--limit 50` and 50 unfindable rows a run would never get further.
- **The write asks `Database.getInstance()` each time.** A long run outlives the 15 minute database token (`ORM/index.js`, `tokenExpirationTime`), and only `getInstance` renews it.
- **The pure parts are in `scripts/lib/propertyCoordinatesBackfill.js`** (selection, the row rules, the guarded update, the throttle, the report), and the runner is thin.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (6/10) | the runner, the database client | A long run held one pool, and the token lasts 15 minutes. The failure would be a loud write error, never silent. | Fixed: the client is asked for before each write. |
| P5 (9/10) | `buildReport` | A block on the first row left an empty cursor, and the report told the operator to continue with `--after` and no id. | Fixed with a test: it says to run the same command again. |
| P5 (6/10) | `selectCandidates` | Without `--limit` all candidate rows are loaded at once. | Accepted. The number of listings is small, and the run is throttled anyway. |
| P5 (6/10) | a dry run | The result of a dry run is not saved, so `--commit` geocodes again. | Accepted. The data at Nominatim can change, and a saved plan could go stale. |
| P4 (7/10) | the top-level `catch` | After an error in a write the report is lost. | Accepted, and described above: the last `written` line is the cursor. |

## Failure modes

| Failure | Test | Handling | Visible |
|---|---|---|---|
| Nominatim blocks (429 or 403) | Yes | The run stops, the row is not counted | `Stopped: Nominatim answered 429 ...` with the cursor, exit code 1 |
| Nominatim down or 5xx | Yes | Counted in `requestErrors`, the row stays null | The report |
| Host saves the address during the run | Yes | The guarded update changes 0 rows | `skipped` |
| Row with only one of the two values | Yes | Never written | `skipped`, with the id |
| Answer outside the valid range | Yes | Not written | `notFound` |
| Mistyped flag | Yes | Error before the database is opened | The message and exit code 1 |
| Wrong schema (`TEST=true`) | No | None | `schema=...` on the first line |
| Database token expires | No | The client is renewed before each write | A write error if renewing fails |

## Tests

`backend/test/scripts/propertyCoordinatesBackfill.test.js` has 70 tests with mocks and no real database and no real Nominatim: the arguments, the row rules, the point check, the throttle with an injected clock, the fetch wrapper (a block, other errors, the order of wait and request), the row flow, the guarded update, both selections, the loop and the report.

Mutation checks, each reverted:
- the `IS NULL` guards removed from the update: 1 test failed
- the dry-run check removed, so a dry run would write: 2 failed
- a half point treated as a candidate: 6 failed
- the throttle without its wait: 2 failed
- a block counted as "not found": 1 failed
- any non-null point accepted: 8 failed

Also checked by hand, with the network stubbed: one `geocodeAddress` call sent two requests (the street, then the postal-code retry) and both went through the wrapper, 300 ms apart with a 300 ms interval. The runner itself (the database part) has no jest test. **I could not run it against the real database or the real Nominatim**, so the first dry run with `--limit 10` is the real check.

Baseline: the backend suite had 39 suites failing on `acceptance` before this change (missing modules and live-database tests). Others that failed under load pass when run alone.

## Not in scope

- **A postal-code point.** When the street is not found, `geocodeAddress` falls back to the postal code, and the point is the centre of that area. The script cannot tell which case it was, because `geocodeAddress` does not say. The guest map circle then may not contain the property (see the 2026-12-11 review).
- **Saving a dry run to a file** and replaying it.
- **Asking the hosts** to save a missing address again. The script only lists them.
- **The host-side map**, still open in #778.
- **Running it automatically** after a deploy. That is excluded on purpose.
