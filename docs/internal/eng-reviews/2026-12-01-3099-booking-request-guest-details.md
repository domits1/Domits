# #3099 Store the phone, the message and the house rules acceptance of a booking request

Branch: `elite-site-properties-request-store`, from `acceptance`. Issue: #3099. Reviewed before every commit, each guard broken on purpose, then reviewed again as a whole, with a second review.

```
POST /public/sites/{siteId}/bookings  { guest: { name, email, phone? }, message?, acceptsHouseRules? }
        │  readGuestNote: phone trimmed, message cleaned, empty ▶ null
        ▼
getByIdempotencyKey (addSelect guest_phone, house_rules_accepted_at)
        │ found ──▶ same site, property, dates, guests, name, email, phone, message, acceptance? ── yes ──▶ replay 201
        │                                                                                     └─ no ───▶ 422 idempotency_key_reused
        ▼ not found
insert with named columns: guest_phone, special_request = message,
                           house_rules_accepted_at = createdat only for acceptsHouseRules === true
        │ unique violation on the key, or 40001 ──▶ the winner's row through the same comparison, 503 without a row
        ▼
event and emails as before (phone and message only in the host email)
```

| Risk | Where it is closed |
|---|---|
| The pull request merged before the migration | `Booking.js` maps both columns with `select: false` and `insert: false`, so ordinary reads and inserts never name them; `bookingEntity.test.js` checks the SQL TypeORM builds. Only this route names them, and it answers 503 `booking_service_unavailable` until both columns exist, without storing anything. The migration stays a precondition of the merge. |
| A retry with the same details | Phone and message are cleaned the same way before they are stored and before they are compared; other spaces or line breaks still replay. |
| Two sends at the same time with different phones | The loser reads the winner's row, which differs, so it answers `idempotency_key_reused` and the client sends its own request. |
| Two sends at the same time that end in a serialization failure | On Aurora DSQL the losing insert can fail with `40001` (`OC000`) instead of `23505`. Both read the row of the key: a replay or `idempotency_key_reused`, and 503 `booking_service_unavailable` when no row has the key or that read fails (found by a separate review); the tests check that the read uses the request's own key. |
| A migration that stopped halfway | The first check lists all four (schema, column) pairs with type, length, nullability and default: no rows to go on, exactly the four expected rows when it already ran, anything else stops (found by a separate review; before, two rows of `test` alone read as done). |
| The quote panel of a single-property site | It sends no phone, no message and no acceptance; `null` equals `null`, so its replays and its rows are as before, with three empty columns. |
| Old rows without phone or message | A retry without them replays as before. |
| Two requests on one key, only one with the house rules accepted | The stored acceptance (set or empty) is compared with `acceptsHouseRules === true` on a replay and in the insert race, so a mismatch answers `idempotency_key_reused` like a changed phone; a row with an empty column still replays a request without the acceptance (found by a separate review). |
| The acceptance stored by mistake | Only the boolean `true` stores it; `"true"`, `false` and absent store nothing. |
| The phone or message in a log line | The event and the emails stay as before. A failed insert now logs only the name, code, message and stack of the error: a TypeORM error carries the SQL parameters, which hold phone and message (found by the second review). |

Not closed: a request sent before the deploy with a phone, a message or the house rules accepted, whose answer was lost and which is retried after the deploy, answers `idempotency_key_reused` and the client sends a second request; an empty column cannot tell "no phone" from "sent before the deploy". Refusing a request without the acceptance and a house rules box on the quote panel come in a later change. The host dashboard does not show the stored phone or acceptance yet. Truvi reads `guest_phone` in its mapper but selects its own columns, so it does not get the stored phone without a change there.

Guards broken on purpose: 4 of 4 for the model (each column read or inserted by default), 7 of 7 for storing, 5 of 5 for the replay comparison, 6 of 6 for the acceptance in that comparison (both paths, an empty column, the body value itself), 5 of 5 for the race (no lookup on `40001`, a replay without the comparison, a replay without a row, 409 for `idempotency_key_reused`, a lookup by another key, found by its second review), the first migration check broken back to "two rows mean done" (5 of 9 checks red), and the log fix was red before it. A first round also found `update: false` protected nothing, so it was dropped.

Backend `npm test`: green except five suites that are red on acceptance too (`lambdaRepository`, `builder-unit-unhappy-path`, `end-to-end`, `propertyRatingTrendsRepository`, `propertyReviewPerformanceRepository`, 26 tests).
