# feat(channex): worker step that closes a listing and takes it off one OTA's channel (#506)

Pull request: #4133
Issue: #506
Reviewed commit: staged diff on feat/506-channel-disconnect-worker (base acceptance at e9a94faf8)
Result: no blocking findings before the pull request; 1 blocking finding from review, fixed

Third of four pull requests for switching an OTA off for one listing (design note D5). The worker gets every dependency passed in and nothing builds it yet: PR 4 wires it into the outbox worker. So this one changes no behaviour and needs no migration.

```
row DISCONNECTING, disconnectRequestedAt empty ─▶ availability 0 for the listing's room types ─▶ markClosed
  ▼ ≥ 60 s later
getChannel ─▶ remove this listing's mappings (settings null) ─▶ remove its property,
              or deactivate the channel when no other property is left
  ▼
full sync queued (the other OTAs reopen) ─▶ DISCONNECTED
channel deleted in Channex (404) ─▶ full sync, DISCONNECTED
failure ─▶ retry next run; not retryable or the 8th attempt ─▶ full sync, ERROR, CHANNEX_CHANNEL_DISCONNECT_FAILED logged
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (7/10), earlier review | `detachProperty` | A channel whose property list could not be read would look empty, and deactivating it would switch the host's other listings off on that OTA too. | Fixed before this pull request: an empty property list, or a listing still mapped but not on the channel, ends in `CHANNEX_CHANNEL_PROPERTIES_UNKNOWN` without touching the channel. Tested. |
| P1 (9/10), review (Achraf, Karim) | `close` | `pushAvailability` was called without `requestTimeoutMs`, and the provider has no default (`null`). A hanging Channex call could outlive the Lambda, keep the listing lock for five minutes and never count as an attempt. | Fixed: the close passes `CHANNEX_ARI_OUTBOX_DEFAULTS.PROVIDER_REQUEST_TIMEOUT_MS` (8 s). Tested. |
| P2 (8/10), review (Achraf), follows from #4130 | `takeOff` | With one row per listing (#4130), two listings of one Airbnb channel can be taken off in overlapping runs; the mapping update replaces the whole set, so one change would be lost. | Fixed: the take off holds a lock per channel (`channel:<id>`) next to the listing lock; a held lock leaves the row for the next run. Tested. |
| P3 (7/10), review (Achraf) | `takeOff` | A 404 from `getChannel` ended in "Needs attention", but a channel deleted in Channex no longer carries the listing. | Fixed: a 404 queues the full sync and marks the row DISCONNECTED. Accepted risk: this assumes Channex answers a missing permission with 403, not 404; the production key has access to all properties, checked on staging 7 Dec: a deleted channel answers 404. Results: `2026-12-07-506-channex-channel-codes.md`. Tested. |
| P3, review (Achraf) | time budget | One take off can make three 8 s calls; a row started late in a 45 s run on a 60 s Lambda can be cut off. | PR 4: the worker's own budget (15 s) and its start time inside the run are checked there. |
| P4, review (Karim) | comments | "No comments in the code." | Partly: the Clean Code Standards say "comment why, not what". The one comment that said what was removed; the why comments stay. |
| P2 (7/10) | `takeOff` | Channex replaces the mapping set as a whole; a mapping added between `getChannel` and `updateChannel` is lost. | Accepted in D5 (2 Dec): the read comes right before the write. Staging 7 Dec: the whole-list replace works as expected; the single-mapping route was not tried and is not needed, since the risk stays accepted. Results: `2026-12-07-506-channex-channel-codes.md`. |
| P3 (7/10) | `close` | Availability 0 closes the listing on every OTA, not only the one switched off, for about two minutes, and up to about eight minutes when Channex keeps failing. | Accepted: Channex support's advice (18 Nov); per-OTA stop sell was advised against. The full sync reopens the others in every outcome, ERROR included. |
| P4 (6/10) | `processRowSafely` | If queuing the full sync itself throws on the last attempt, the row stays DISCONNECTING and the next run tries again. | Accepted: that only happens while the database is failing, and the next run finishes the row once it is back. Logged as `CHANNEX_CHANNEL_DISCONNECT_THREW`. |

## What already exists

- `buildForwardSyncRange` from the outbox writer: the close uses the same 500-day range as the full sync, so the same dates are closed and later reopened.
- The outbox worker's listing lock: passed in as `locks`, so the switch-off and the outbox never send for one listing at once (wired in PR 4).
- `CHANNEX_WARNING` handling from #4083: a 2xx with a warning is not counted as closed.

## Failure modes

| Path | Failure | Test | Handling | Visible to the host |
|---|---|---|---|---|
| close | Channex 5xx | yes | retry next run | Disconnecting stays |
| close | 2xx with warning | yes | ERROR, full sync | Needs attention |
| take off | listing already off the channel (re-run) | yes | only finishes | Disconnected |
| take off | 422 | yes | ERROR, full sync, logged | Needs attention |
| any | 8 retryable failures | yes | ERROR | Needs attention |
| any | key unreadable | yes | retry | Disconnecting stays |
| any | lock held by another run | yes | left for the next run | no |
| take off | channel lock held for another listing | yes | left for the next run | Disconnecting stays |
| take off | channel deleted in Channex (404) | yes | full sync, DISCONNECTED | Disconnected |
| close | Channex hangs | yes (timeout passed) | 8 s timeout, retry next run | Disconnecting stays |
| any | unexpected throw | yes | counts as an attempt, lock released | as above |

The alarm `channex-channel-disconnect-failed` on `CHANNEX_CHANNEL_DISCONNECT_FAILED` was added on 7 Dec (production runbook, Alarms).

## Not in scope

- Building the worker and the outbox hold: PR 4.
- Noticing a channel switched off outside Domits: after PR 4 (Fri 4 Dec).
