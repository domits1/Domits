# #3099 An Elite website with up to 100 properties

Branch: `3099-elite-site-properties-100`. Issue: #3099. Decision: Stefan, 2026-12-10, from 12 to 100 properties per Elite website.
Reviewed: every commit before it was made, then the whole branch once more as a review question.

## What broke or got slow at 100

| Where | At 12 | At 100 | Done |
|---|---|---|---|
| Public search, `EliteSitePropertiesHome.jsx` | one quote request with every property | the backend refuses more than 12 ids, so the whole search fails | the site asks in batches of 12, at most 3 requests at a time; the backend keeps its cap of 12 per request (`MAX_WEBSITE_QUOTE_PROPERTY_IDS`) |
| A batch that fails | n/a | a part of the list without prices | those properties show as not loaded, with Try again; more than 3 are named by count |
| Snapshots at publish, `published_site_properties_json` | fits | 0.55 to 2.2 MB of JSON; listings with 10 to 20 photos (10.5 to 22.7 KB) reach the 768 KiB cap at 35 to 75 properties | plain JSON up to 768 KiB as before, gzipped only above it; refused above 768 KiB gzipped or 4 MiB unpacked |
| Owner check on save and publish | 11 Cognito calls | 99 Cognito calls at once per save or publish | the host from the token and one `WHERE id = ANY` read; a property deleted after it was on the site and sent again counts as new and is refused |
| Editor and create flow | short lists | 100 rows without a way to find one | a "Find a listing" field above 10 listings; moving is hidden while searching |

Not on the path of the site or the editor, so left at 12: `bookingEngine/set` (wishlist), `getActivePropertiesByHostId` (calendar fallback, iCal form), and the `.limit(12)` feeds of the home page. The editor reads listings from `hostDashboard/all`, which has no limit. The prerender and the sitemap cover only the home page of a site, so they do not grow with the properties.

```
search ▶ 100 ids ▶ 9 requests of ≤ 12 ▶ 3 at a time ▶ each: ≤ 12 quotes, 4 at a time, 12 s deadline
           └▶ a failed request ▶ its ids as "not loaded" ▶ Try again
publish ▶ owner check (1 read) ▶ 99 listings, 4 at a time ▶ JSON ≤ 4 MiB ▶ plain ≤ 768 KiB, else gzip ≤ 768 KiB ▶ transaction
render  ▶ read column ▶ plain array, or gunzip ▶ live host and status ▶ public view
```

## Decision: gzip in the existing column, only above the old limit

Context: 99 snapshots of 5.6 to 22.7 KB (12 live listings, approximated through the public listing read) fit in one 1 MiB column only when the listings are small. Options: a new table with one row per property (a migration on `main`, more statements in the publish transaction), trimming the snapshot (the site uses nearly every section), or gzip in the column. Choice: plain JSON as before while it fits the old 768 KiB limit, and gzip wrapped as `{ "gzip": "<base64>" }` only above it, because it needs no migration and the largest measured listing takes 5.6 KB gzipped. A deploy rolled back to before this change still reads every site that fits the old limit; a larger site reads as empty until the host publishes again, and more than 12 properties do not work on the old code anyway.

## Publish time at 100 properties

Asked in review by Enes, elcoleta and Mehedi. Measured on 2026-12-15: the real read path of a publish, `getFullPropertyAttributesWithFullLocation` for the main property and `buildForPublish` for 99 other properties (4 at a time), run from Karim's laptop against schema `test` with 99 different active listings. Read only: a guard refused every statement that was not a single SELECT, so the publish transaction itself did not run.

| Run | Main property | 99 snapshots | SELECTs | Snapshot JSON |
|---|---|---|---|---|
| 1 (cold) | 0.8 s | 9.4 s | 2,707 | 277 KiB |
| 2 | 0.2 s | 7.0 s | 2,703 | 277 KiB |

Opening the database connection took another 2.0 s, which a warm Lambda already has. So the reads of a 100 property publish took 7 to 10 s, about 12 s with a cold connection: under the 15 s asked in review and the 29 s of API Gateway. `SITE_PROPERTY_LOAD_BATCH_SIZE` stays 4.

This is an upper bound measured from a laptop: one round trip to DSQL took 20.5 ms there, while the Lambda runs in the same region as the database. What the number leaves out:

- The test listings are small (277 KiB for 99). Real listings of 5.6 to 22.7 KB add JSON and gzip work; the photos of a listing are read in one query, so more photos do not add queries.
- `test` lags the models. `property.bookingtype`, `property.cleaning_fee`, `property_location.longitude` and `property_rule.value_new` do not exist there and were left out of the selects in memory. The tables `property_calendar_override` and `property_ical_source` are missing; only the calendar of the main property reads them, and those reads return empty when the table is absent.
- Not timed: the rest of the request (owner and plan checks, the publish transaction, the summary read). Apart from writing the larger column, it does not grow with the number of properties.

## Open risks

- The public render answer carries every served snapshot: about 0.7 MB at 100 median listings and up to 2.2 MB, uncompressed, because API Gateway `wkmwpwurbc` has no `minimumCompressionSize`. Turning that on is an AWS change, not in this branch.
- A guest search at 100 properties runs 100 quotes and records about 200 quote events; in the worst case it waits 3 rounds of the 12 s backend deadline.
- Two tabs saving the draft: the last save wins (`upsertDraft` overwrites by property), as before.
- Rolling the backend back to the limit of 12 after a host stored more refuses that host's saves and publishes, and the site shows its main property only.
