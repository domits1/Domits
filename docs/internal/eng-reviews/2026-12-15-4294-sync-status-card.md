# feat(channex): Sync status card backend on the Distribution tab (#4294)

Pull request: #<fill in after opening>
Issue: #4294 (under #2869)
Design: `docs/partner/integrations/channel_manager/channex/channex_sync_status_card_design.md` (approved by Enes 15 Dec), plan `channex_sync_status_card_plan.md` in the same folder
Reviewed: each part before its commit, then the whole branch (self-review: no second reviewer was run)
Result: no blocking findings

Every READY listing in the Distribution tab's list and refresh answers now carries a `syncStatus` block: whether
the listing is in sync, when a change was last sent, what is still waiting, recent problems with the dates and
change types, the bookings per platform, and the first checks after a platform is connected. No new route, so no
API Gateway work. The card itself (frontend) follows in its own PR.

```
readChannels (per READY listing)
  ├─ Promise.all: syncSummary · channel rows · booking activity per platform
  ├─ platform cards (label SYNCING when waitingCount > 0)
  └─ readSyncStatusOrNull
       ├─ booking activity missing? ─▶ syncStatusUnavailable
       ├─ Promise.all: listRecentOutcomes (7 days, ≤ 500) · listFullSyncRows (≤ 30)
       │               · channel rows again, only when this load wrote one
       └─ buildSyncStatus (pure rules, listingSyncStatus.js) ─▶ syncStatus
          any read throws ─▶ log CHANNEX_DISTRIBUTION_SYNC_STATUS_UNAVAILABLE, syncStatusUnavailable
```

## Commits

1. `docs(channex): design for the Sync status card on the Distribution tab (#2869)`
2. `docs(channex): plan for the Sync status card, problems carry all change types (#4294)`
3. `feat(channex): rules for the Sync status card (#4294)`: the pure rules, 35 tests
4. `refactor(channex): read booking counts and last received date in one query (#4294)`: no behaviour change for the platform cards
5. `feat(channex): sync status per listing on the Distribution tab (#4294)`: outbox reads plus wiring
6. `docs(channex): sync status in the listing contract and review record (#4294)`

## Decisions

- Approach A: `syncStatus` sits in the existing listing answer (design note, Approaches).
- A platform is named in a problem only when it is the only Live platform and was connected before the failure; otherwise "your platforms" (Enes).
- Problems carry all change types of the failed row, since one save can change several (Enes).
- Host-facing text never names the company behind Domits; the checks say "Prices sent", "Availability sent", "Existing bookings imported" (Enes).
- The rows of the channel table are read a second time only when this load wrote one (a platform connected in the Channex screen just now), so its first checks show on the answer the host comes back to.
- A failed booking read makes the card unavailable instead of showing "0 upcoming bookings".
- `docs/partner/API/distribution.md` is the partner listingDetails API, so the contract went into section 6 of `channex_host_self_distribution_design.md` instead.

## Findings

| Severity | Where | Note | Decision |
|---|---|---|---|
| P3 | `channexBookingAvailabilityBridge.js` `listBookingActivityBySource` | `departuredate > $2` moved into `SUM(CASE …)`, so the query reads all the listing's bookings, not only upcoming ones. No booking index starts with `property_id`, which was already true of the old query. | Accepted; a few hundred rows per listing at most (Enes). |
| P3 | `channexDistributionListingsService.js` `readChannels` | `syncSummary` shares the `Promise.all` with the channel rows, so if it fails the platform cards become unavailable, the same as `hasWaitingRows` before. | Kept: without the waiting count a card could say Live while changes are on the way. Design note failure table updated (Enes). |
| P3 | `channexAriOutboxRepository.js` `listRecentOutcomes` | `LIMIT 500`: a listing with more than 500 sent and failed rows in 7 days could push an older failure out, and the card would say In sync. | Accepted as a known limit; about 70 saves a day on one listing (Enes). |
| P3 | `channexAriOutboxRepository.js` `syncSummary`, `listFullSyncRows` | Filtered only on `domitspropertyid`, while both outbox indexes start with `status` (migration `20260924_create_channex_ari_outbox.sql`), so each READY listing would read the whole table on every load. | Fixed: the statuses are named (`status IN (…)`), so the `(status, domitspropertyid, createdat)` index can be used; tests pin the SQL (Enes). `EXPLAIN` on production (15 Dec) still chose a read of the whole table through the primary key: the table holds 181 rows, so that is the cheaper plan today. The index path is there for when the table grows. |
| P3 | `readSyncStatusOrNull` | A failed booking read logs twice: `CHANNEX_DISTRIBUTION_BOOKING_COUNT_UNAVAILABLE` and `CHANNEX_DISTRIBUTION_SYNC_STATUS_UNAVAILABLE`. | Kept: each line says what the host misses (Enes). |
| P2 | all new SQL | Only checked as text (no SQL-executing test, #3924). | `EXPLAIN` of the four statements on production Aurora DSQL (Enes, 15 Dec): all four return a plan. Outbox: 181 rows read through the primary key; booking: about 830 rows read in full. Both cheap at this size. |

## Not in scope

- The card in the browser: its own short plan and PR after this backend is merged.
- An alarm on `CHANNEX_DISTRIBUTION_SYNC_STATUS_UNAVAILABLE`: the card already tells the host to refresh; the outbox's own failures are alarmed.
- An outbox index that starts with `domitspropertyid`: not needed once the statuses are named.

## Failure modes

| New path | Realistic failure | Test | Handling | Host sees |
|---|---|---|---|---|
| `listRecentOutcomes` / `listFullSyncRows` | DSQL timeout | yes | caught, logged | "We couldn't load the sync status. Use Refresh to try again."; platform cards load |
| booking activity | read fails | yes | card unavailable | same message, never "0 bookings" |
| channel row written in this load | row missing from the first read | yes | rows read again | post-connect checks on the first answer |
| `syncSummary` | read fails | existing | channels and card unavailable | the platform cards' own unavailable message |

## Verification

- Red then green for each part; touched files 199/199.
- Mutation: removing the second read of the channel rows turns "a platform connected in this load shows its first checks" red.
- Whole backend suite: only the 13 known acceptance failures.
