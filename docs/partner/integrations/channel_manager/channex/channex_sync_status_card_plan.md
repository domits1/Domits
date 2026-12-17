# Sync status card Implementation Plan (#4294, under #2869)

**Goal:** Each READY listing on the Distribution tab carries a `syncStatus` block (or `syncStatusUnavailable: true`) that the host's Sync status card renders.

**Architecture:** Pure rules in one util (`listingSyncStatus.js`) decide the pill, problems and post-connect checks from plain rows. Two repository reads feed it: three new outbox queries and one booking query that replaces the upcoming-count query. `ChannexDistributionListingsService` wires them into the existing list and refresh responses, with its own try/catch so a failed sync read never hides the platform cards.

**Tech Stack:** Node.js ESM, Aurora DSQL raw SQL, Jest (backend). React card afterwards (Rakib/Enes, separate plan).

**Spec:** `docs/partner/integrations/channel_manager/channex/channex_sync_status_card_design.md`

## Global Constraints

- Only for listings whose distribution status is READY; others get no `syncStatus`.
- A failed read: leave `syncStatus` out, set `syncStatusUnavailable: true`, log `CHANNEX_DISTRIBUTION_SYNC_STATUS_UNAVAILABLE` with `domitsPropertyId` and `error`; channels still returned.
- Windows: problems and post-connect = last 7 days (`7 * 24 * 60 * 60 * 1000`); at most 5 problems returned, plus `problemCount` with the total.
- Pill order: any problem → `NEEDS_ATTENTION`; else `waitingCount > 0` → `SENDING`; else `IN_SYNC`.
- Host-facing text names no company behind Domits (frontend copy; backend returns codes only).
- No new route, no new table, no migration.

## Review Focus

1. A failed change later fixed by a save for the same type and overlapping dates must drop off (pill back to green) — Task 1 test `drops a failure a later processed row covers`.
2. A failure older than the platform's connection must not name that platform — Task 1 test `names no platform connected after the failure`.
3. FULL_SYNC rows already cleaned up (listing on longer than 30 days) must count as DONE, not as missing — Task 1 test `a cleaned-up full sync counts as sent`.
4. Booking sources Domits does not map to a platform (DIRECT, Offline) must not show up as platforms — Task 3 test `ignores sources that are no platform`.
5. One throwing read (outbox or bookings) must leave channels intact — Task 4 test `a failing sync read keeps the channels`.

---

### Task 1: Sync status rules (pure)

**Files:**
- Create: `backend/functions/.shared/channelManagement/utils/listingSyncStatus.js`
- Test: `backend/functions/ChannelManagement/tests/listingSyncStatus.test.js`

**Interfaces:**
- Produces: `SYNC_STATE = { IN_SYNC, SENDING, NEEDS_ATTENTION }`, `PROBLEM_KIND = { NOT_ACCEPTED, NOT_SENT }`, `CHECK = { DONE, SENDING, FAILED, REFUSED, ADD_YOURSELF }`, and
  `buildSyncStatus({ summary, recentRows, fullSyncRows, bookingActivity, channels, channelRows, now }) -> syncStatus` (shape exactly as the spec's "The response").
  Inputs: `summary = { lastSentAt: number|null, waitingCount: number }`; `recentRows` / `fullSyncRows` = outbox rows `{ status, kind, changeTypes: string[], dateFrom, dateTo, failureReason, updatedAt }`; `bookingActivity = { [otaCode]: { upcomingCount, lastReceivedAt } }`; `channels` = the cards already built (`{ otaCode, label }`); `channelRows` = Domits channel rows (`{ otaCode, status, createdAt, lastErrorCode }`).

- [ ] **Step 1: Write the failing tests** (one `describe` per rule, `NOW = 1_750_000_000_000`, `DAY = 86_400_000`)
  - `pill: failure wins over waiting, waiting over in sync` → states for (1 problem, 3 waiting) / (0, 3) / (0, 0) are `NEEDS_ATTENTION`, `SENDING`, `IN_SYNC`.
  - `drops a failure a later processed row covers` → FAILED rates 20270103–20270105 at NOW-2·DAY plus PROCESSED rates 20270101–20270110 at NOW-DAY → `problems: []`, state `IN_SYNC`.
  - `keeps a failure when the later row is another type or other dates` → PROCESSED availability (same dates), or PROCESSED rates 20270201–20270205 → 1 problem.
  - `failures older than 7 days are not problems` → FAILED at NOW-8·DAY → none.
  - `reason to kind` → `"CHANNEX_WARNING price below min"` and `"CHANNEX_REJECTED"` → `NOT_ACCEPTED`; `"MAX_ATTEMPTS_EXCEEDED"`, `"CHANNEX_UNAUTHORIZED"`, `"CHANNEX_NOTHING_SENT"`, `"CHANNEX_SYNC_FAILED"` → `NOT_SENT`.
  - `at most 5 problems, newest first, with the total` → 7 failures → `problems.length === 5`, `problemCount === 7`, first `at` is the newest.
  - `names the only live platform connected before the failure` → channels `[{ otaCode: "BookingCom", label: "LIVE" }]`, row createdAt NOW-5·DAY, failure at NOW-DAY → `otaCode: "BookingCom"`.
  - `names no platform connected after the failure` → row createdAt NOW-DAY, failure NOW-2·DAY → `otaCode: null`; and two LIVE channels → `null`.
  - `post-connect only for ACTIVE rows created in the last 7 days` → rows at NOW-2·DAY (in) and NOW-9·DAY (out).
  - `full sync row to check` → newest `rates` row PROCESSED → `pricesSent: "DONE"`; PENDING → `"SENDING"`; FAILED → `"FAILED"`; `restrictions` FAILED with `rates` PROCESSED → `pricesSent: "FAILED"`.
  - `a cleaned-up full sync counts as sent` → `fullSyncRows: []` → `pricesSent` and `availabilitySent` `"DONE"`.
  - `a change of price and availability in one save reports both` → row with `changeTypes: ["availability", "rates"]` → problem `changeTypes` equal to that list.
  - `bookings imported` → row `lastErrorCode: null` → `"DONE"`; `"CHANNEX_IMPORT_REFUSED"` → `"REFUSED"`; otaCode `"Vrbo"` → `"ADD_YOURSELF"`.
  - `bookings per platform` → `platforms` lists each LIVE/SYNCING channel's otaCode with `upcomingBookingCount` and `lastReceivedAt` from `bookingActivity` (0 / null when absent); `upcomingBookingCount` total is the sum.

- [ ] **Step 2: Run, expect FAIL** — `cd backend && npx jest functions/ChannelManagement/tests/listingSyncStatus.test.js` → "Cannot find module".

- [ ] **Step 3: Implement `buildSyncStatus` in `listingSyncStatus.js`**
  Small named helpers (`isCoveredBy`, `problemKindOf`, `blamedOtaCode`, `fullSyncCheck`, `postConnectOf`); no I/O. "Covered" = same change type in `changeTypes`, later `updatedAt`, and `dateFrom <= failure.dateFrom && dateTo >= failure.dateTo`. `pricesSent` takes the worse of `rates` and `restrictions` (FAILED > SENDING > DONE).

- [ ] **Step 4: Run, expect PASS**, then the whole backend suite: `cd backend && npx jest` (13 known acceptance failures only).

- [ ] **Step 5: Commit** — `feat(channex): rules for the Sync status card (#4294)`

### Task 2: Outbox reads for the card

**Files:**
- Modify: `backend/functions/.shared/channelManagement/repositories/channexAriOutboxRepository.js`
- Test: `backend/functions/ChannelManagement/tests/channexAriOutboxRepository.syncStatus.test.js` (style of `...waiting.test.js`, `mockClient`)

**Interfaces:**
- Produces on `ChannexAriOutboxRepository`:
  - `syncSummary(domitsPropertyId) -> { lastSentAt: number|null, waitingCount: number }` — one query: `max(CASE WHEN status = PROCESSED THEN updatedat END)` and `count(CASE WHEN status IN (PENDING, PROCESSING) THEN 1 END)`, `WHERE domitspropertyid = $1`.
  - `listRecentOutcomes(domitsPropertyId, { since }) -> row[]` — `status IN (FAILED, PROCESSED) AND updatedat >= since`, `ORDER BY updatedat DESC LIMIT 500`.
  - `listFullSyncRows(domitsPropertyId) -> row[]` — `kind = FULL_SYNC`, `ORDER BY updatedat DESC LIMIT 30`.
  Rows mapped to `{ status, kind, changeTypes, dateFrom, dateTo, failureReason, updatedAt }` with numbers, the way `healthSummary` maps.
- `hasWaitingRows` is removed; Task 4 switches its one caller to `syncSummary`.

- [ ] **Step 1: Failing tests** — for each method: parameters (`["listing-1", …status constants…]`), `domitspropertyid = $1`, the LIMIT, and the mapping of a string row (`{ lastsentat: "1750000000000", waitingcount: "3" }` → `{ lastSentAt: 1750000000000, waitingCount: 3 }`; `null` stays `null`). Delete `channexAriOutboxRepository.waiting.test.js` in the same commit.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement the three methods; remove `hasWaitingRows`.**
- [ ] **Step 4: Run the file, expect PASS; `EXPLAIN` the three statements on production DSQL (Enes) — they must return a plan; then the whole suite.**
- [ ] **Step 5: Commit together with Task 4** (removing `hasWaitingRows` breaks the service until it is rewired; one coherent commit keeps the repository green).

### Task 3: Booking activity per platform

**Files:**
- Modify: `backend/functions/.shared/channelManagement/channexBookingAvailabilityBridge.js` (`countUpcomingBookingsBySource` → `listBookingActivityBySource`)
- Modify: `backend/functions/.shared/channelManagement/utils/upcomingOtaBookings.js` (`upcomingBookingCountsByOta` → `bookingActivityByOta`)
- Test: `backend/functions/ChannelManagement/tests/upcomingOtaBookings.test.js`, new `backend/functions/ChannelManagement/tests/bookingActivityBySource.test.js`

**Interfaces:**
- `listBookingActivityBySource(propertyId, nowMs) -> [{ bookingSource, upcomingCount, lastReceivedAt }]` — one `GROUP BY booking_source` with `SUM(CASE WHEN departuredate > $2 AND LOWER(status) IN (…active…) THEN 1 ELSE 0 END)` and `MAX(createdat)`, `booking_source IS NOT NULL`.
- `bookingActivityByOta(rows) -> { [otaCode]: { upcomingCount, lastReceivedAt } }` — same source mapping as today; several sources of one platform add their counts and keep the newest date.

- [ ] **Step 1: Failing tests** — SQL shape and params; `"BookingCom"` and `"booking.com"` merge (counts add, newest `lastReceivedAt`); `ignores sources that are no platform` (`DIRECT`, `Offline`, `STANDALONE_SITE` → absent).
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement; the service's `readUpcomingBookingCountsOrNull` becomes `readBookingActivityOrNull` and card counts read `activity[otaCode]?.upcomingCount ?? 0`** (update the two service test files' `bookings` mock in this commit).
- [ ] **Step 4: Run the touched files and the whole suite, expect PASS.**
- [ ] **Step 5: Commit** — `refactor(channex): read booking counts and last received date in one query (#4294)` (no behaviour change for the platform cards).

### Task 4: Wire `syncStatus` into the listing response

**Files:**
- Modify: `backend/functions/.shared/channelManagement/services/channexDistributionListingsService.js`
- Test: new `backend/functions/ChannelManagement/tests/channexDistributionListingsService.syncStatus.test.js`; adjust the `outbox` mock in `...list.test.js` and `...refresh.test.js` to `syncSummary`.

**Interfaces:**
- Consumes: Task 1 `buildSyncStatus`, Task 2 methods, Task 3 `readBookingActivityOrNull`.
- Produces: READY listings get `syncStatus` or `syncStatusUnavailable: true`; platform card labels use `summary.waitingCount > 0` instead of `hasWaitingRows`.

- [ ] **Step 1: Failing tests**
  - `a READY listing carries the sync status` → mocks return one PROCESSED summary, no failures → `syncStatus.state === "IN_SYNC"`, `lastSentAt` passed through.
  - `a failing sync read keeps the channels` → `listRecentOutcomes` rejects → `channels` still has the BookingCom card, `syncStatusUnavailable: true`, no `syncStatus`, one `console.error` with `"CHANNEX_DISTRIBUTION_SYNC_STATUS_UNAVAILABLE"`.
  - `not-READY listings get no sync status` → PROVISIONING listing has neither key.
  - `waiting rows still turn a live card into Syncing` → `waitingCount: 2` → card label `SYNCING`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** — in `readChannels` read `syncSummary` in the existing `Promise.all` (replaces `hasWaitingRows`); after the cards are built, `readSyncStatusOrNull({ domitsPropertyId, summary, bookingActivity, channels, rows })` reads `listRecentOutcomes(since = now − 7 days)` and `listFullSyncRows` and calls `buildSyncStatus`; its own try/catch. `readChannels` returns `{ channels, syncStatus }`; `describeListing` spreads `syncStatus` or `syncStatusUnavailable: true`.
- [ ] **Step 4: Run the four service/repository files and the whole suite, expect PASS.**
- [ ] **Step 5: Commit (with Task 2)** — `feat(channex): sync status per listing on the Distribution tab (#4294)`

### Task 5: Docs, review record, PR

**Files:**
- Modify: `docs/partner/integrations/channel_manager/channex/channex_host_self_distribution_design.md` section 6 (the listing contract: `syncStatus` and `syncStatusUnavailable`). `docs/partner/API/distribution.md` is the partner listingDetails API, not this one.
- Create: `docs/internal/eng-reviews/2026-12-15-4294-sync-status-card.md`

- [ ] **Step 1: Add `syncStatus` to the listing contract (section 6 of the host self-distribution note).**
- [ ] **Step 2: Whole-branch eng-review; record findings and decisions.**
- [ ] **Step 3: Commit** — `docs(channex): sync status in the listing contract and review record (#4294)`; PR to acceptance (title and body in chat). After deploy: open the tab on a READY test listing and check the response in the network tab.

The card itself (React, `PlatformCardsSection.js` placeholder → `SyncStatusCard.js`, WCAG checks from the spec) gets its own short plan once this backend is merged.
