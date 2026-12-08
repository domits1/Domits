# feat(channex): hosts switch an OTA off for one listing from the Distribution tab (#506)

Pull request: #4138
Issue: #506
Reviewed commit: feat/506-disconnect-channel-table at c5b12d56b, diff against acceptance (21 files)
Result: no blocking findings

Fourth and last of the switch-off pull requests (design note D5). PRs 1–3 (#4130 table, #4132 Channex calls, #4133 worker step) are merged and change nothing on their own; this one adds the route, wires the worker into the outbox and shows the labels. **The migration (`dsql_channel_integration_channel_runbook.md`) is applied before this is merged**: from here on the outbox reads the table on every run.

```
host clicks Off ─▶ POST …/host/listings/{id}/channels/{channelId}/disconnect
  ▼ service: host's listing? channel on this listing's Channex property? (404 otherwise)
  ▼ row for (channel, listing) DISCONNECTING ─▶ 202, card "Disconnecting"
outbox worker, every minute:
  ▼ runDisconnects first (rows start only in the first 15 s) ─▶ close, wait, take off (PR 3)
  ▼ outbox per listing: a listing with a DISCONNECTING row is HELD, its changes wait
  ▼ switch-off ends ─▶ full sync queued ─▶ the other OTAs reopen; ERROR ─▶ card "Needs attention"
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10), found after the merge of #4130 | `channexChannelDisconnectService.js:90,112` | The service still called `findByChannexChannelId`, renamed in #4130 to `findByChannelAndListing`. Its tests mock the repository, so they stayed green; every switch-off would have thrown at runtime. | Fixed in this branch: both the first check and the re-read after a refused insert look up the row by channel and listing. The test asserts the call. |
| P3 (8/10) | `channexAriOutboxWorker.js`, `DISCONNECTS_BUDGET_MS` | Review of #4133: one take-off can make three 8 s calls. | Checked: rows start only in the first 15 s, so the last one ends by about 39 s, inside the 45 s run budget and the 60 s Lambda. No change. |
| P3 (7/10) | `channelDisplayLabel.js`, ERROR row | A row in ERROR shows "Needs attention" even after the channel was switched off in Channex itself; a new Off click answers DISCONNECTED but writes nothing, so the card keeps the label. | Fri 4 Dec, outside-disconnect detection (C): an inactive channel with an ERROR row gets its own reason, and the row is closed. |
| P4 (6/10) | `listDisconnecting`, 10 rows per run | Rows waiting the minute after the close keep their place at the front, so with more than 10 switch-offs at once the newer ones wait one more minute. | Accepted: a minute's delay, no data at risk. |

## What already exists

- The outbox's listing lock: the switch-off uses it through `tryLock`/`unlock`, plus a `channel:<id>` key for the take-off (fits the 64-character `syncType`, checked 3 Dec).
- `enqueueChannexFullSync` from the outbox writer: the switch-off's full sync, wrapped in `withDsqlRetry`, throws on failure so the worker counts it.
- `refuseUnlessHostListing` and the live-mapping check shared with the connect screen (`liveChannexMapping.js`).
- The `userId` comes from the query string like every other host route in this controller; the API Gateway authorizer work (#3266) covers all of them, not this route alone.

## Failure modes

| Path | Failure | Test | Handling | Visible to the host |
|---|---|---|---|---|
| route | channel not on this listing | yes | 404 `DISTRIBUTION_CHANNEL_NOT_FOUND` | "Refresh the page" message |
| route | double click or two requests at once | yes | update skips a running row, the index refuses the insert, re-read → 202 | Disconnecting |
| route | database fails while saving | yes | thrown, 500 | the frontend's generic error |
| route | Channex list fails | yes | 503 try again later | message |
| outbox | listing switching off | yes | HELD, sent after the full sync | no |
| outbox | the switch-off step throws as a whole | yes | logged, the outbox run continues | Disconnecting stays |
| listings | booking count read fails | yes | count null, labels still shown | no count line in the dialog |
| listings | table missing (migration not applied) | no | every listing fails in the run loop | **no**: that is why the runbook says apply first |

## Not in scope

- Detecting a channel switched off or removed outside Domits, and cards for channels gone from Channex: Fri 4 Dec (C).
- Importing an OTA's existing bookings automatically when a channel first appears: Fri 4 Dec.
- Done 7 Dec: the alarm on `CHANNEX_CHANNEL_DISCONNECT_FAILED`, and the real Channex shapes on staging (deactivate when already inactive, the 404 for a deleted channel); the single-mapping route was not needed. Results: `2026-12-07-506-channex-channel-codes.md`.
