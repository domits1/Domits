# Channex run limits: booking poll and outbox worker (#3927)

## Why

On 11 December 2026 at 10:11 UTC the `ChannelManagement` Lambda hit its 60-second limit and AWS cut the run off (alarm `channelmanagement-errors`). Logs Insights showed it was the 15-minute booking poll (runs at :11, :26, :41, :56): 60.0 s at 10:11, 53.6 s at 10:26, 18–24 s at 10:41 and 10:56, about 6 s the rest of the day. Channex was slow for about an hour and the poll has no limits. The outbox worker has the same class of gap (#3927), not seen in production yet.

Goal: a slow Channex or a growing number of listings delays this work, but never gets a run cut off.

## Problems

Booking poll (`channexBookingPollingService.js`):
1. No run budget: it polls every account and every active listing one by one until done.
2. The booking-feed request has no timeout (`providerClient.js`, feed `fetch`); every other Channex call has 5–8 s.
3. The order is the same every run, so a slow period skips the same listings at the end every time.
4. A cut-off run leaves the listing's poll lock `RUNNING` for up to 5 minutes; the booking webhook for that listing then answers 503 (Channex retries, so bookings are late, not lost).

Outbox worker (`channexAriOutboxWorker.js`, #3927):
5. The 45 s budget is checked only between listings; one listing can make up to 20 calls of up to 8 s.
6. `claim` and `recoverStaleProcessing` have no `LIMIT`; Aurora DSQL refuses more than 3,000 changed rows per transaction, so a very large backlog for one listing would fail every run.

## Approaches

1. **Oldest checked first, from data that already exists (chosen).** Each listing's poll lock row (`integration_sync_state`, sync type `booking_poll:<listing>`, `lastSyncedAt`) already holds the time of its last poll. Read those in one query, poll never-polled listings first, then oldest first, and start no new listing after the budget. Common pattern (time-boxed batch, most overdue first). No new table, no migration.
2. Random order each run. Least code, but no guarantee a listing isn't skipped several runs in a row; harder to test.
3. One Lambda invocation per account (fan-out). Scales furthest, but needs manual AWS setup and doesn't help today: nearly all listings sit under one shared Domits Channex account.

Dropped: raising the Lambda timeout (hides the problem, overlaps the every-minute schedule) and polling listings in parallel (Channex rate limits, complexity).

## Design

Booking poll:
- An 8 s timeout on the booking-feed request (same value as the other Channex calls). A timeout is a temporary failure for that listing; its lock is released as `FAILED`, so it is retried next run.
- A run budget of 45 s from the start of the poll. Before each listing, if the budget is spent, stop; no new listing starts.
- Order: listings without a poll state row first, then by `lastSyncedAt` ascending. One query per account for the state rows, not one per listing.
- The summary gets `stoppedEarly` and `propertiesDeferredCount`, so a run that stopped in time is visible in the poll log.
- If reading the last-poll times fails, the poll logs `CHANNEX_BOOKING_POLL_ORDER_UNAVAILABLE` and polls in the original order (eng-review, Enes: the backup must never stop for the order).
- PR review (Mounir, Karim, Puok, Mehedi, elcoleta): the budget must also hold inside a listing. The poll starts no new listing after 30 s and no new booking after 40 s; the 40 s deadline goes into the one-page pull (`collectPulledChannexBookingImports` already stops on it), so the poll stays on one feed page. A run that stops early logs `CHANNEX_BOOKING_POLL_STOPPED_EARLY`.

Outbox worker:
- Check the budget before every Channex call, not only between listings. A group sends one request per call type (up to 8 s each); its last request must still start before the deadline (PR review). A group that can't start in time gets the existing `DEFERRED` outcome: the rows wait for the next run and no attempt is counted.
- A row that was partly sent before the deadline keeps its attempt, the same rule as the per-run call limit; after 8 such runs it ends `FAILED` and the `channex-outbox-rows-failed` alarm emails (eng-review, Enes: accepted, unlikely and repairable with a full sync).
- Checked before the PR: `EXPLAIN` of both new statements on production Aurora DSQL (14 Dec 2026) returns a plan (`Limit`, `Sort`, `Nested Loop Anti Join`), so DSQL accepts `IN (SELECT … ORDER BY … LIMIT)` in an `UPDATE`.
- `claim` and `recoverStaleProcessing` get a `LIMIT` (row cap well under 3,000, same approach as `cleanup`), so a large backlog drains over several runs.

Not changed: schedules, the Lambda timeout, the webhook, the 5-minute stale-lock rule.

## Testing

Test-first, unit level, with the existing fakes:
- Poll stops starting listings after the budget and reports the deferred count.
- Poll orders listings never-polled first, then oldest `lastSyncedAt`.
- Feed request aborts after the timeout and the listing's lock is released.
- Worker defers the remaining groups of a listing when the budget runs out mid-listing; no attempt is counted.
- `claim` and `recoverStaleProcessing` SQL carry a `LIMIT`.

## Left to the builder

The exact row cap, how the budget is passed into the poll (start time + budget, like the worker's `runStartedAt`), and splitting the work into commits.
