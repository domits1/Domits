# feat(distribution): add a Sync history card to the Distribution tab (#506)

Pull request: not opened yet
Issue: #506
Reviewed commits: `ea39a7dc4`, `71df0170d`, `733fc7473`, `59516016a`, `2531a677c`, `55aac03e3`, `bf4b02d35`
Result: no blocking findings open

This replaces the "Sync health" coming-soon card with a card that lists the last 10 syncs of the picked property, from real data and read-only. It sits next to the Last sync card and shows only where that card shows. The Last sync review (#3923) deferred it as "the sync history card in a later pull request".

The branch starts from `origin/acceptance`. The platform cards stack (#3978, #3982, #3984, #4007) also edits `HostChannelDistribution.js`, so whichever lands second merges acceptance and resolves that file.

## Decisions

1. **The list route, not `/latest`.** `GET /integrations/channex/sync-evidence?domitsPropertyId=…&limit=10` through the existing `listChannexSyncEvidence`. No new fetch code and no `userId`: the handler overwrites it from the token. The route is in the same allowlisted array as `/latest`, so the same users reach it.
2. **The service refuses a missing property.** `/latest` answers 400 without one, but the list answers the whole account. The tab never asks without a property, and `getSyncHistory` throws as well.
3. **One shared outcome rule set.** The rules moved from `LastSyncCard.js` to `utils/syncOutcome.js` in a no-behaviour-change commit, so both cards say the same thing for the same sync. The history uses only `tone` and `label`.
4. **List rows have no counts.** `/latest` returns `warningCount` and `errorCount`; the list returns the `warnings` and `errors` arrays. The row mapper counts the arrays before the shared rules run.
5. **A slim row, immediately.** The list answers whole evidence rows, including payload snapshots, `rawDetails`, notes and error details. `toSyncHistoryRow` keeps only `id`, `startedAt`, `kind`, `tone`, `outcomeLabel`, `warningCount` and `errorCount`, so nothing else is held in state or logged.
6. **No notes, no codes.** Only counts are shown. The notes and errors are written for engineers and may hold ids and provider messages. See open question 5.
7. **Host words for the kind.** A `Map` from `syncType` to a label. An unknown or missing type shows "Sync", and the raw value is never shown. A `Map`, so `"constructor"` cannot match an inherited property.
8. **A broken answer is an error, not an empty history.** An answer without an `items` list throws, and the card shows the error sentence instead of "No syncs yet".
9. **The newest-first order is the backend's.** The rows are not re-sorted.
10. **One shared request guard.** `usePropertyScopedRequest` holds the "no request without a property, drop the old data at once, ignore a late response" logic for both hooks. Since the review update below, only `useSyncHistory` uses it.
11. **The helper reads `request` and `select` through a ref.** A first version put them in the effect dependencies. An inline function then restarted the request on every render (an endless GET loop, found by a mutation check that hung Jest). The ref removes that footgun.
12. **The locale stays `nl-NL`.** `formatDateTime` is shared and unchanged. The locale is a known follow-up from Karim's review and will be fixed in one place later.

## Findings

One eng-review ran on each staged diff before its commit. No P1 or P2 finding came out of this PR.

| Severity | Where | Finding | Decision |
|---|---|---|---|
| Defect, fixed before the commit | `hooks/useLatestSyncEvidence.test.js` | "ignores a late response for a property that is no longer selected" passed with the guard removed: the late resolve ran outside `act`, so React never rendered the stale update. | Fixed in commit 2: the resolve is wrapped in `act`. With the guard removed, 3 tests now fail. |
| Nit, fixed before the commit | `hooks/usePropertyScopedRequest.js` | The comment said the endpoint answers 400 without a property. True for `/latest`, not for the list. | Reworded to "Without a property nothing is requested". |
| P3 (7/10) | `hooks/usePropertyScopedRequest.test.js` | With `request` and `select` back in the dependencies, the loop hangs Jest and is caught only by a timeout, not by an assertion. | Accepted: React does not throw for this loop (the updates run in passive effects), so a clean failure needs a more involved test. |
| P4 (5/10) | `HostChannelDistribution.js` | A property change now sends two GETs, `/latest` and the list. The Last sync item is the newest row of the list. | Fixed in the review update below: one GET serves both cards. |
| P4 (4/10) | `utils/syncHistoryRows.js` | `filter(Boolean)` drops `null` but not a truthy non-object entry. | Accepted: the backend sends objects. |
| Nit | `channexDistributionService.test.js` | The missing-property `test.each` also calls `getSyncHistory()` with no argument in every case. | Accepted: redundant, harmless. |

## Architecture and data flow

Level: component. The request guard and the rules are separate from the cards, and the view only places them.

```text
HostChannelDistribution (view)
  └─ useSyncHistory ─▶ usePropertyScopedRequest ─▶ channexDistributionService.getSyncHistory ─▶ listChannexSyncEvidence (channexApi.js)
        │                (guard: no property, stale response, 404)
        └─ select: toSyncHistory ─┬─▶ rows   ─▶ toSyncHistoryRow ─▶ describeSyncOutcome (utils/syncOutcome.js, shared), kind label (Map)
                                  └─▶ latest ─▶ toOutcomeInput of the first row
  ├─ LastSyncCard      ◀─ latest, load state
  └─ SyncHistoryCard   ◀─ rows (no payloads), load state
```

```text
no property ──▶ IDLE (no card, no request)
property    ──▶ LOADING ──▶ LOADED: rows, or "No syncs yet for this property."
                       ├──▶ UNAVAILABLE (404 CHANNEX_NOT_FOUND): no card
                       └──▶ ERROR (anything else, or an answer without a list): one sentence on the card
property changes ──▶ previous rows dropped at once, new request, late response ignored
```

## What already exists

- `listChannexSyncEvidence` and `requestChannex` (the Bearer token, the URL building) are reused as they are.
- The Last sync card's outcome rules, `formatDateTime`, the card, badge and `output`/`alert` conventions, are reused and now shared. The Last sync card reads its item from the same request as the history.
- The view's `showLastSync` condition gates both cards.

## Failure modes

| Failure mode | Test coverage | Handling and user-visible result |
|---|---|---|
| A late response for the previously picked property | Hook tests (strong, with `act`) | Ignored: the rows of the current property stay. |
| An answer without an items list | Row rules and hook tests | The error sentence on the card, not "No syncs yet". |
| 404 `CHANNEX_NOT_FOUND` | Hook and view tests | No card (the status card explains it). |
| 500, network failure, or any other 404 | Hook and view tests | One sentence on each of the two cards (they share the one request), the detail in the console, and the page is unaffected. |
| An unknown or missing `syncType` | Row rule tests | "Sync"; the raw value is never shown. |
| A missing `warnings` or `errors` list | Row rule tests | Counted as 0. |
| A request without a property | Service and hook tests | Refused in the service; the hook never asks. |
| A very large answer (payload snapshots, 10 rows) | Not covered | Not handled here: only the backend can slim it. See open question 1. |

None is a critical gap.

## Not in scope

- A slim list answer or a summary view. That is a backend change (open question 1).
- Showing notes, error codes, task ids or date ranges of a sync.
- A Refresh for this card. Like the Last sync card, it loads when the property is picked, with no polling.
- Moving the Last sync and Sync history cards into the platform cards section when `MOCK_HOST_DISTRIBUTION_ENABLED` goes live (open question 6).
- The locale of `formatDateTime`.
- The `panoramaElitePagesPin` failure inherited from acceptance (#3099).

## Open questions

For the pull request description.

1. **Response size, not measured.** The list route answers whole evidence rows, including `groupedOutboundPayloadSnapshot` and `rawDetails`, for all 10 rows. I could not call the route without an allowlisted Cognito token, so the size is not measured. Request for Enes: a slim list (reuse `formatChannexEvidenceLatestSummary` for the list, or a `view=summary` parameter) so a host does not download payload snapshots for ten rows. A property change now sends two requests, `/latest` and the list.
2. What is the full set of `status` values written to evidence? The shared rules fall back to "Warnings" for an unknown one.
3. Are the booking syncs (`booking_pull`, `booking_receive`, `booking_ack`) wanted in a host's sync history, or only price and availability syncs? The route takes one `syncType` per request, so showing only some would need a filter on the backend or on the frontend.
4. What does `restrictions` cover exactly (prices plus stay rules, or stay rules only)? "Prices and stay rules" is a guess.
5. Should the notes ever be shown, and if so, which? The safe route would be a fixed list of known note codes mapped to host sentences, which needs the backend to say what notes can exist.
6. When the platform cards go live, where do the Last sync and Sync history cards move? Both sit under the account-level `isConnectedOrNeedsAttention`, which is false while `MOCK_HOST_DISTRIBUTION_ENABLED` is on.
7. Are "Sync history", "Sync" (the fallback kind) and "Full sync" (for `certification_full`) the right words? The final copy belongs to Ilan.

## Test results

- The distribution folder: 15 suites, 224 tests, all passing (11 suites and 147 tests on `origin/acceptance`).
- New in this PR, 77 tests: the row rules (35), the service call (5 new), the hook (12), the shared request helper (2), the card (14) and the view (9 new; three existing view tests were scoped to the Last sync card and one made to also 404 the history).
- The full web suite: 304 suites passed, 1 failed. 4351 tests passed, 1 failed, 47 skipped.
- The one failure is `src/features/hostdashboard/website/tests/panoramaElitePagesPin.test.jsx`, also failing on `origin/acceptance` (#3099) and unrelated to this change. `siteHostRouting.test.jsx` failed once under full-suite load and passes alone and on the re-run.
- Deliberate breaks checked against the tests, each caught: the stale-response guard, the property pairing, the 404 rule, the request without a property, the `limit`, a `userId` sent, the service guard, `select` not applied, polling, re-sorting, an unknown type shown raw, an inherited-property lookup, counts from the lists, payloads kept in the row, an answer without a list read as empty, an outcome rule changed in the shared util (fails both cards' tests), counts at zero, the singular form, the alert role, the unavailable state, the badge tone, the empty sentence, the date, the Sync health placeholder, the property passed to the hook, the rows and the load state passed to the card.
- Two breaks are not caught, for the reasons above: a card rendered outside the `showLastSync` gate (an equivalent mutant: with no connection no property is selected, so the hook stays idle), and the `request` and `select` dependencies put back in the helper (the loop hangs Jest and is caught by a timeout, not an assertion).

## Review update (PR #4030 review)

- **One request per property.** The view sent `GET /sync-evidence/latest` for the Last sync card and `GET /sync-evidence?limit=10` for the Sync history card. The newest row of the list is the latest sync, so `/latest` is gone from the tab. `useSyncHistory` now returns `{ rows, latest, loadState }` and `LastSyncCard` reads `latest` and the same load state. `useLatestSyncEvidence` and the service function `getLatestSyncEvidence` are deleted. `channexApi.getLatestChannexSyncEvidence` stays: `ChannexDiagnosticsPanel` uses it.
- **Field check before the change.** Everything `LastSyncCard` reads is in a list item: `status`, `overallSuccess`, `startedAt`, `finishedAt`, and `warnings` and `errors` as arrays, whose lengths are the `warningCount` and `errorCount` of `/latest` (`formatChannexEvidenceRow` against `formatChannexEvidenceLatestSummary`). `/latest` also returns `providerCalled`, `notesSummary`, `taskIds` and the date range, which the card never read. Both routes use the same `listByFilters`, ordered `startedAt DESC`, and differ only in the limit (1 and 10).
- **One mapping.** `toOutcomeInput` builds the six fields once. The row mapper and `latest` both use it, so the two cards cannot disagree about the same sync. `toSyncHistoryRows` became `toSyncHistory`, which returns `{ rows, latest }` and still throws on an answer without a list.
- **Consequences accepted.** A failed list request now shows the error sentence on both cards (before, the Last sync card could load while the list failed). A 404 `CHANNEX_NOT_FOUND` hides both cards from the one shared state. The guard stays as it was: no request without a property, old data dropped at once, a late response ignored.
- **Known limit.** Two syncs with the same `startedAt` could in theory come back in a different order for limit 1 and limit 10. With one request the two cards can no longer disagree.
- **Not changed, by decision.** `showLastSync` needs `isConnectedOrNeedsAttention`, which is false while the platform cards preview is on. This is intended for now (open question 6).
- **Comments.** The team rule is no new comments in code. Against `origin/acceptance` this PR adds no comment line except the edited header of `channexDistributionService.js`, which now names `getSyncHistory`. Comments that moved with their code were removed too, because GitHub shows them as added lines. The reasons live here:
  - **Outcome rules (`utils/syncOutcome.js`):** the first matching rule wins. Warnings are checked before success, because the backend sets `overallSuccess` to true for `COMPLETED_WITH_WARNINGS`. `FAILED` and `INVALID_REQUEST` count as a failure even without errors. `BLOCKED` and `NOOP` are written on every attempt that had nothing to send or was not ready, so they are neither success nor failure. Any other unknown status falls back to the warnings outcome.
  - **Request guard (`hooks/usePropertyScopedRequest.js`):** no request without a property. A property change drops the old data at once, and a late response for another property is ignored. Every result remembers its property, so the render in which the selection changes cannot pair the old data with the new property. A 404 `CHANNEX_NOT_FOUND` means the user has no Channex integration, and the status card already explains it. The host sees a fixed sentence, and the real detail goes to the console. `request` and `select` are read through a ref, so a new function on every render cannot restart the request (decision 11).
  - **`getSyncHistory`:** it refuses a missing property because, unlike `/latest`, the list answers the whole account.
  - **`utils/syncHistoryRows.js`:** a row keeps only what the card shows, because the list answers whole evidence rows with payload snapshots, notes and error details. The `syncType` labels sit in a `Map`, so `"constructor"` cannot match an inherited property. An answer without an `items` list throws, so it is an error and never an empty history. The newest sync is the first entry, which is why the same answer feeds the Last sync card.
  - **`SyncHistoryCard`:** an unavailable integration is explained by the status card. Its test formats the expected dates with the same `toLocaleString("nl-NL")` as the card, so it does not depend on the machine's time zone.
- **Mutations, each turned a test red and was reverted:** a second request per property, the latest taken from the last row, the 404 rule removed, the stale-response guard removed, a wrong field in `latest`, and the limit changed.
- **Tests.** The distribution folder: 29 suites, 406 tests, all passing.

## Review update (Sonar duplication in the view tests)

- **Problem.** The Quality Gate failed on PR #4030 with 11.3% duplication on new code, all of it in `HostChannelDistribution.test.js` (110 duplicated lines). The Last sync and Sync history describes repeated the same setup and assertions with only the card name or sentence changed.
- **Change.** The shared setup moved to helpers at the top of the file: `connect`, `renderConnected`, `httpError`, `channexNotFound`, `syncRecord` (replaces `historyItem` and `evidence`), `expectFollowsPicker`, `expectSentenceWhileLoading`, `expectCardErrorSentences`, `settleOn404`, `settleAfterChannex` and `expectNothingRequested`. No source file changed.
- **Same tests.** Every test keeps its name and its expectations, and the count is unchanged (36 `test` declarations, 42 cases). The two cards keep their own assertions where the text differs: the Last sync 404 test still checks both cards, the `Property: ` line and the alert, and the Sync history one still checks the card and its error sentence.
- **One wait order changed.** In the 409 picker test, the wait for the properties request now runs before the wait for the status card text. Both waits remain, so the same state is reached before the assertions.
- **Why helpers and not `describe.each`.** The two cards' test names differ ("shows neither card" and "shows no card"), and a shared table would have forced renames.
- **Mutations, each turned tests red and was reverted:** the 404 rule disabled (2 tests failed) and a second `useSyncHistory` call in the view (3 tests failed).
- **Tests.** The distribution folder: 29 suites, 406 tests, all passing. The full web suite: only `panoramaElitePagesPin.test.jsx` (4 snapshots) failed, the accepted failure.

## Review update (conflict with acceptance, Availability, DRY_RUN)

- **Merge with acceptance.** One conflict, in `COMING_SOON_CARDS` of `HostChannelDistribution.js`. #4082 removed "Per-channel toggles" and this PR replaces "Sync health" with the Sync history card, so only "Room & rate mapping" is left. Taking either side whole would have brought one of the two cards back. The view test that still expected "Sync health" now expects it absent. #4082's Untitled listing code and the `enabled` option of `useChannexDistribution` merged without a conflict.
- **Availability.** The booking availability bridge writes the sync type `booking-availability` (hyphen), which fell back to "Sync". It now reads "Availability", like `availability`. The fallback for unknown types is unchanged.
- **DRY_RUN.** Enes confirmed the statuses written to evidence: SUCCESS, COMPLETED_WITH_WARNINGS, PARTIAL, FAILED, INVALID_REQUEST, BLOCKED, NOOP and DRY_RUN. A test full sync writes DRY_RUN with `overallSuccess: true` and no warnings, so it showed as a green "Synced" although `calledProvider` is false and nothing reached the channel. Without the success flag it fell through to "Warnings". Both were misleading, so DRY_RUN is now checked before the success rule and shows a neutral "Test run" with "Nothing was sent to the channel." The Last sync card shares the rule, so it shows the same when the newest sync is a test run.
- **Unchanged on purpose.** BLOCKED and NOOP still rely on `overallSuccess` being false, and unknown statuses still show "Warnings". The round stays small.
- **Status table after this change.** SUCCESS: Synced. COMPLETED_WITH_WARNINGS: Warnings. PARTIAL: Partly failed. FAILED and INVALID_REQUEST: Failed. BLOCKED: Blocked. NOOP: Nothing to send. DRY_RUN: Test run.
- **Mutations, each turned tests red and was reverted:** the map key changed to `booking_availability` (1 test failed) and the DRY_RUN check disabled (3 tests failed).
