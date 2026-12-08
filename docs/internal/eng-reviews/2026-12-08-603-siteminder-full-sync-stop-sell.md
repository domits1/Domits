# feat: full sync and stop sell for SiteMinder #603

Pull request: #<number>
Issue: #603
Reviewed commits: de35e14b0, 87162e820, 9dd89cfe2 and ef68bb65c. Each one was reviewed as a staged diff before it was made.
Result: no blocking findings while the schedule is off

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (9/10) | siteMinderAvailabilityWorker.js `markProcessed` | A lost DSQL race after SiteMinder accepted the nights failed the run as `UNEXPECTED_ERROR` (Enes on #4201). | Fixed: marking the rows is tried again, and if it keeps losing the villa counts as busy. |
| P2 (8/10) | siteMinderAvailabilityWorker.js `#handle` | The room type was looked up before the rows were claimed, so the full sync of a villa linked in between could be skipped as `NOT_LINKED` (Karim on #4201). | Fixed: the rows are claimed first, and the room type is read after that. |
| P2 (8/10) | siteMinderMappingService.js `syncRoomType` | While a villa moved to another room type it had two active ones for a moment, and the worker refuses that for good. | Fixed: the old room type goes off before the new one goes on. |
| P2 (8/10) | siteminder-availability-schedule.md, Full Sync | The full sync sends 750 nights once. Nights that come within reach later are only sent when they change. SiteMinder forbids repeating the full sync. | Accepted for now, on the go-live list in the runbook. It starts to matter a year after linking at the earliest for a hotel that sells 400 nights ahead, but at once for one that sells 750. |
| P3 (7/10) | siteMinderMappingService.js `#linkRoomType` | SiteMinder keeps the last availability of a room type that is no longer linked, so it stays on sale there. | Accepted: in the runbook. It belongs in the unlink flow. |
| P3 (7/10) | siteMinderAvailabilityWorker.js `toISOString().slice(0, 10)` | "Today" is the UTC day, which is wrong for a villa west of UTC after UTC midnight (Karim on #4201). | Accepted for now, on the go-live list. The sandbox also accepts yesterday, so it can be solved. |
| P3 (6/10) | propertyController.js `[STOP_SELL_CHANGE]: ["stopSell"]` | A stop sell that goes from empty to off also counts as a change, and sends a night that did not change. | Accepted: it happens once per night, and SiteMinder gets the right answer. |

## Why the code is like this

- **The full sync runs once, when a villa is linked.** SiteMinder only allows it for the first setup and can suspend us for frequent ones. So linking the same room again sends nothing, and there is no schedule.
- **It can also be started by hand** (`full-sync`), because nothing is written down while availability is off. It needs a villa id or the word `all`, so an empty event never syncs everything.
- **750 nights**, the furthest SiteMinder takes. The sandbox accepted it.
- **The room type is linked last, and the link is taken back when queueing fails.** Otherwise a link that broke halfway would count as linked the next time and never get its full sync.
- **It uses the same outbox as a change.** So it gets the same lock, retries and alarms, and a booking made during the sync is never overwritten by an older answer.
- **A stop sell goes out as a closed night, not as a restriction.** One villa is one unit, so it has the same effect, and it needs no rate plans.
- **A stop sell has its own change type.** With the `restrictions` type every minimum stay would send nights that did not change, which SiteMinder forbids. Channex does not get the new type, because it already gets the stop sell as a restriction.

```
link a villa ──▶ SiteMinderFullSync ──┐
full-sync by hand ─▶ (750 nights) ────┤
                                      ▼
host sets a stop sell ──▶ siteminder_ari_outbox ──▶ push-availability ──▶ SiteMinder
                  │                                  (open = 1, closed = 0)
                  └──▶ channex_ari_outbox, as a restriction (unchanged)
```

## Failure modes

| Code path | Realistic failure | Test | Handling | Visible to the user |
|---|---|---|---|---|
| Linking a villa | The full sync cannot be queued | yes | the link is taken back and the error goes to the caller | yes |
| Linking a villa | It breaks before the room type is linked | yes | linking again queues the full sync | yes |
| Linking a villa | Availability is switched off | yes | linked, `fullSyncQueued: false`, run `full-sync` later | in the answer |
| `full-sync` by hand | A villa that is not linked | yes | the run fails with the counts | yes |
| `full-sync` by hand | No villa in the event | yes | the run fails, nothing is queued | yes |
| Saving a stop sell | The SiteMinder row cannot be written | yes, the fan-out tests | the whole save rolls back | yes, the host gets an error |

## What already exists

- The outbox, its writer, the fan-out and the worker (#4094, #4121, #4191, #4201). This adds no table and no migration.
- `ARI_CHANGE_SOURCE.GO_LIVE`, which the Channex full sync already uses.

## Not in scope

- The endpoint and the screen where a host links or unlinks a villa.
- Rates, minimum and maximum stay, closed to arrival and closed to departure.
- The EventBridge rule, the alarm and the environment variables: by hand, with `siteminder-availability-schedule.md`.
