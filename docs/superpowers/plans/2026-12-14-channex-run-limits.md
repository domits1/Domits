# Channex Run Limits Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The booking poll and the outbox worker stop in time when Channex is slow, so AWS never cuts a `ChannelManagement` run off at 60 seconds (#3927).

**Architecture:** Three small limits in existing code, no new tables: a timeout on the booking-feed request, a 45 s budget plus oldest-first order in the booking poll, and a budget check before every call plus row caps in the outbox worker.

**Tech Stack:** Node.js ESM, Jest (`cd backend && npm test -- <path>`), Aurora DSQL via raw SQL in repositories.

**Spec:** `docs/superpowers/specs/2026-12-14-channex-run-limits-design.md`

## Global Constraints

- Feed request timeout: 8,000 ms (same as `CHANNEX_ARI_OUTBOX_DEFAULTS.PROVIDER_REQUEST_TIMEOUT_MS`).
- Poll run budget: 45,000 ms from the poll's `startedAt`.
- Poll order: listings without a poll state row first, then `lastSyncedAt` ascending.
- Worker: a group that cannot start before the deadline gets `OUTCOME.DEFERRED` (no attempt counted).
- Row caps stay well under Aurora DSQL's 3,000 changed rows per transaction.
- Not changed: schedules, Lambda timeout, webhook, the 5-minute stale-lock rule.
- Backend layering: provider = data layer, services = business; one test file per behaviour under `backend/functions/ChannelManagement/tests/`.

## Review Focus

1. A feed request that hangs (never answers): the listing must end `FAILED`/released, never leave its lock `RUNNING` → Task 1 test + Task 2 test "timeout releases the lock".
2. An account whose listings were never polled (no state rows at all): all are polled, in mapping order → Task 2 ordering test.
3. Budget runs out mid-account with two accounts: the second account starts nothing and is counted as deferred → Task 2 budget test.
4. Budget runs out after one group of a listing in the worker: earlier groups keep their real outcome, later groups are `DEFERRED` → Task 3 test.
5. `recoverStaleProcessing` with more stale rows than the cap: returns the capped count, rest recovered next run → Task 4 test.

---

### Task 1: Timeout on the booking-feed request

**Files:**
- Modify: `backend/functions/.shared/channelManagement/providers/channex/providerClient.js` (`listBookingRevisionFeed`, around line 1127)
- Test: `backend/functions/ChannelManagement/tests/channexBookingFeedTimeout.test.js` (create)

**Interfaces:**
- Produces: `listBookingRevisionFeed(credentials, { externalPropertyId, page = null, requestTimeoutMs = FEED_REQUEST_TIMEOUT_MS })`, `FEED_REQUEST_TIMEOUT_MS = 8000`. On timeout it returns its existing failure shape (`success: false`) with `timedOut: true` and an error message naming the timeout; it never throws.

- [ ] **Step 1: Write the failing test** — `test("gives up on a feed request that does not answer within 8 seconds")`: mock `global.fetch` with a promise that rejects only when its `signal` aborts; use Jest fake timers; advance 8,000 ms; expect `result.success === false` and `result.timedOut === true`. Second test: a normal answer still returns the revisions.
- [ ] **Step 2: Run** `npm test -- channexBookingFeedTimeout` → FAIL (no abort, the promise never settles / no `timedOut`).
- [ ] **Step 3: Implement** with an `AbortController` + `setTimeout(requestTimeoutMs)` around the existing `fetch`, cleared in `finally`, same pattern as `readAllPages`.
- [ ] **Step 4: Run** the new test and `npm test -- channexBookingPull` → PASS.
- [ ] **Step 5: Commit** `fix(channex): stop a booking-feed request after 8 seconds (#3927)`.

### Task 2: Budget and oldest-first order in the booking poll

**Files:**
- Modify: `backend/functions/.shared/integrations/repositories/integrationSyncRepository.js` (add one read)
- Modify: `backend/functions/.shared/channelManagement/utils/channexBookingPollUtils.js` (pure ordering helper, budget constant)
- Modify: `backend/functions/.shared/channelManagement/services/channexBookingPollingService.js` (`pollLatestChannexBookings`, `pollAccount`)
- Test: `backend/functions/ChannelManagement/tests/channexBookingPollingBudget.test.js` (create)

**Interfaces:**
- Produces: `integrationSyncRepository.listStatesBySyncTypePrefix(integrationAccountId, prefix) -> Array<{ syncType, lastSyncedAt }>` (one query).
- Produces: `orderMappingsForPoll(mappings, lastPolledAtByPropertyId: Map<string, number>) -> mappings` (never-polled first in their original order, then `lastPolledAt` ascending; does not mutate input).
- Produces: `CHANNEX_BOOKING_POLL_TIME_BUDGET_MS = 45_000`.
- Produces on the poll response: `stoppedEarly: boolean`, `propertiesDeferredCount: number`.
- Consumes: Task 1's `timedOut` failure (a timed-out listing is released as `FAILED` by the existing path).

- [ ] **Step 1: Write the failing tests**
  - `orders never-polled listings first, then the oldest`: mappings A (polled 10:00), B (none), C (polled 09:00) → B, C, A.
  - `starts no listing after 45 seconds and counts the rest as deferred`: fake `Date.now`, each listing poll advances 20 s, 4 listings → 3 polled, `stoppedEarly: true`, `propertiesDeferredCount: 1`.
  - `a second account starts nothing once the budget is spent`: 2 accounts → second account's listings all deferred.
  - `a timed-out feed releases the listing's lock`: feed returns `{ success: false, timedOut: true }` → `releaseLock` called with status `FAILED`.
- [ ] **Step 2: Run** `npm test -- channexBookingPollingBudget` → FAIL.
- [ ] **Step 3: Implement**: `orderMappingsForPoll` + constant in the utils file; `listStatesBySyncTypePrefix` in the repository (`syncType LIKE 'booking_poll:%'`, map `booking_poll:<id>` → id); in the service compute `deadlineMs = startedAt + CHANNEX_BOOKING_POLL_TIME_BUDGET_MS`, order each account's active mappings, check the deadline before each listing (and before each account), count skipped ones, and pass `deadlineMs` into the existing pull (`pullLatestChannexBookingsForResolvedContext` already accepts `deadlineMs`).
- [ ] **Step 4: Run** the new test plus `npm test -- ChannelManagement` → PASS.
- [ ] **Step 5: Commit** `fix(channex): give the booking poll a 45-second budget, oldest listings first (#3927)`; update `UnifiedMessaging/docs/channex-booking-polling.md` "How it works" with the budget and order in the same commit.

### Task 3: Budget check before every Channex call in the outbox worker

**Files:**
- Modify: `backend/functions/.shared/channelManagement/services/channexAriOutboxWorker.js` (`run`, `processProperty`, `sendAndRecord`)
- Test: `backend/functions/ChannelManagement/tests/channexAriOutboxWorker.property.test.js` (add tests)

**Interfaces:**
- Produces: `processProperty(domitsPropertyId, { runStartedAt, deadline })` and `sendAndRecord(account, domitsPropertyId, rows, { deadline })`; `run` passes `deadline = runStartedAt + timeBudgetMs`. `deadline` undefined means no limit (keeps existing callers and tests working).

- [ ] **Step 1: Write the failing test** `defers the groups that cannot start before the deadline`: three groups, the first send advances fake time past the deadline → group 1 sent with its real outcome, groups 2 and 3 recorded `DEFERRED` (rows released, attempt taken back), `syncCalendarChange` called once.
- [ ] **Step 2: Run** `npm test -- channexAriOutboxWorker.property` → FAIL (all three sent).
- [ ] **Step 3: Implement**: in the send loop, before the bucket limit check, `if (deadline !== undefined && this.now() >= deadline)` push `{ sent: false, result: { outcome: OUTCOME.DEFERRED, reason: null, taskIds: [] } }` and continue.
- [ ] **Step 4: Run** `npm test -- channexAriOutbox` → PASS.
- [ ] **Step 5: Commit** `fix(channex): check the outbox time budget before every Channex call (#3927)`.

### Task 4: Row caps on claim and stale recovery

**Files:**
- Modify: `backend/functions/.shared/channelManagement/utils/channexAriOutboxConstants.js` (`CLAIM_BATCH: 500`, `RECOVER_BATCH: 1_000`)
- Modify: `backend/functions/.shared/channelManagement/repositories/channexAriOutboxRepository.js` (`claim`, `recoverStaleProcessing`)
- Test: `backend/functions/ChannelManagement/tests/channexAriOutboxRepository.claim.test.js` (add tests)

**Interfaces:**
- Produces: `claim(domitsPropertyId, { now, runStartedAt, batch = CLAIM_BATCH })`, `recoverStaleProcessing({ now, staleMs, batch = RECOVER_BATCH })`; return shapes unchanged.

- [ ] **Step 1: Write the failing tests**: the SQL of `claim` and of `recoverStaleProcessing` limits the rows through an `id IN (SELECT … LIMIT $n)` subquery with the batch as a parameter (500 and 1,000 by default; an explicit `batch` is passed through); `claim` keeps the same `claimableRowSql` rule and orders the inner select by `createdat` so the oldest changes go first.
- [ ] **Step 2: Run** `npm test -- channexAriOutboxRepository` → FAIL.
- [ ] **Step 3: Implement** the subquery pattern used by `cleanup`; the inner select uses the same alias the `claimableRowSql` helper expects.
- [ ] **Step 4: Run** `npm test -- channexAriOutbox` → PASS.
- [ ] **Step 5: Commit** `fix(channex): cap the rows claimed and recovered per outbox run (#3927)`.

### Finish

- [ ] Whole backend suite (`cd backend && npm test`): only the 4 known PropertyHandler baseline failures.
- [ ] Eng-review of the branch diff; record in `docs/internal/eng-reviews/2026-12-<day>-3927-run-limits.md`.
- [ ] PR text in chat; after merge and deploy, live check: the poll summary in the `integration_sync_log` shows `stoppedEarly: false` and duration in CloudWatch REPORT lines stays well under 45 s.
