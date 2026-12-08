# feat: send changed villa availability to SiteMinder #603

Pull request: branch `feature/603-siteminder-availability-worker`, opened after #4191 was merged
Issue: #603
Reviewed commits: de10c04d8 (worker), 6419093cf (Lambda task), and the fixes for the points of Enes on #4124 and #4191. The outbox queue and the nights of a villa are #4191.
Result: no blocking findings while the schedule is off. Two points must be solved before it is turned on (the P1 findings). Each commit was reviewed as a staged diff before it was made, and the whole branch again after it was brought onto acceptance (5398af2d8).

Step 4, the last one, of sending Domits availability to SiteMinder. Steps 1 to 3 are #4059, #4094 and #4121. The plan is in `backend/functions/SiteMinder-Integration/docs/siteminder-availability-sync-design.md`.

```
 rows due in siteminder_ari_outbox
        │
        ▼
 room type of the villa ──none──▶ SKIPPED          ──two──▶ FAILED
        │ one
        ▼
 lock the villa ──taken──▶ next run
        │
        ▼
 claim the rows ─▶ read the villa as it is now ─▶ open or closed per night ─▶ SiteMinder
                                                                                │
                       PROCESSED ◀── accepted ──────────────────────────────────┤
                       FAILED    ◀── refused, or the mapping is wrong ──────────┤
                       PENDING   ◀── anything temporary, never given up ────────┘
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | backend/functions/PropertyHandler/controller/propertyController.js:135 `restrictions: ["stopSell", ...]` | A stop sell in the host's calendar is a restriction change, and SiteMinder only gets availability. The night stays on sale at SiteMinder. | Open, blocks go-live and not this pull request: nothing is sent while the switch is off. Listed in the enablement steps and the design note. |
| P1 (9/10) | backend/functions/SiteMinder-Integration/business/siteMinderAvailabilityWorker.js | Only changes are sent. A villa that is linked today keeps the availability SiteMinder already had. | Open, known from the design (the full sync at go-live), the next pull request. Listed in the enablement steps. |
| P2 (8/10) | the plan, `after 5 tries ... they become FAILED` | Five tries are over in 15 minutes. An hour of SiteMinder downtime or a wrong password would lose changes and leave booked nights on sale. | Changed: only a refusal (an OTA error) or a wrong mapping is final. Everything else is tried again, up to once an hour, and from the fifth try the run fails so the alarm sees it. |
| P2 (8/10) | the plan, `the conditional claim lets only one win each row` | Two runs can claim different rows of one villa. The run that read the villa first can reach SiteMinder last and reopen a booked night. | Changed: a lock per villa, the one the Channex worker uses (`integrationSyncRepository.js` `tryAcquireLock`) under the name `siteminder_ari:<villa>`. |
| P2 (7/10) | backend/functions/SiteMinder-Integration/docs/siteminder-reservations-schedule.md, `Reserved concurrency: 1` | With one slot for two tasks, a reservations read can be pushed outside the 2 to 5 minutes SiteMinder allows. | Fixed in the runbook: reserved concurrency 2. |
| P2 (8/10) | backend/functions/SiteMinder-Integration/docs/siteminder-reservations-schedule.md, Required Environment Variables (Enes, on #4124) | `SITEMINDER_AVAILABILITY_ENABLED` and the outbox migration were missing, so saved reservations would queue nothing for SiteMinder. | Fixed in the runbook. |
| P3 (7/10) | backend/functions/SiteMinder-Integration/index.js `problemOf` (Enes, on #4124) | A reservation without an id is skipped and never fails the run, so nobody sees it until SiteMinder fails it to the hotel. | Fixed: `skipped` above 0 fails the run. |
| P3 (6/10) | backend/functions/SiteMinder-Integration/business/siteMinderReservationSync.js `if (confirmations.length > 0)` (Enes, on #4124) | The confirmation is sent after the whole batch. A first batch that is too big for the timeout is never confirmed. | Accepted, in the runbook: a longer timeout for the first run by hand. |
| P3 (7/10) | backend/functions/SiteMinder-Integration/data/siteMinderOutboxQueueRepository.js `recoverStale` (Enes, on #4191) | Rows of a crashed run are given back without a limit, so a villa that crashes its run is tried again every five minutes, and it ends that run for the villas after it. | Fixed: from the fifth try its rows wait an hour and the run fails with `SITEMINDER_AVAILABILITY_STUCK`. Not made `FAILED`, because that would leave a booked night on sale at SiteMinder. |
| P3 (6/10) | siteMinderAvailabilityWorker.js `new Date(this.now()).toISOString().slice(0, 10)` | "Today" is the UTC day. In Asia that is yesterday for part of the day, and SiteMinder may refuse the whole message for it. | Accepted: the Channex writer does the same. To check in the certification, noted in the runbook. |
| P3 (6/10) | backend/functions/SiteMinder-Integration/data/siteMinderSoapClient.js, the 10 second timeout | A message that times out here can still reach SiteMinder after the lock is released, behind a newer one. | Accepted: a timeout puts the rows back, so the current state is sent again a minute later. |
| P3 (6/10) | backend/functions/SiteMinder-Integration/util/otaXml.js `parseOtaResponse` | `<Success/>` counts as accepted, also when SiteMinder adds warnings. At Channex a warning once meant "ignored" (#3620). | Accepted: pmsXchange is not known to do this. To check in the certification. |

## Failure modes

| Code path | Realistic failure | Test | Handling | Visible to the user |
|---|---|---|---|---|
| reservations | SiteMinder sends a reservation without an id | yes | the run fails with the counts | yes, the alarm on `Errors` |
| worker | SiteMinder is down | yes | the rows wait, the run stops, the other villas are tried in the next run | from the fifth try, CloudWatch |
| worker | the password is wrong | yes | the rows wait until it is fixed | yes, CloudWatch |
| worker | SiteMinder refuses a message | yes | `FAILED`, with the text in the log | yes, CloudWatch. The runbook says how to send it again |
| worker | the database fails for one villa | yes | that villa is tried again, the next villa goes on | yes, CloudWatch |
| worker | two runs at once | yes | the second one leaves the villa alone | no |
| worker | the run crashes | yes | the rows are given back after five minutes | no |
| worker | one villa crashes its run again and again | yes | from the fifth try it waits an hour | yes, CloudWatch |
| nights | Channex and SiteMinder get a different answer | yes, a property-based test compares the two for random windows, blocks and bookings | the build fails | no, it never ships |
| switch | it is on in some Lambdas and off in others | no (manual) | each Lambda logs its value after a cold start | no, so the runbook says to check all five |

Broken on purpose, each applied, red, then restored: the queue (5), the nights (7), the worker (15) and the Lambda task (4). One of the worker's survived at first, a Channex mapping taken for a SiteMinder one; every villa in the tests now has both.

## Why the code is like this

The code has no comments (asked by Rakib and Enes on #4191), so the reasons are here.

| Where | Why |
|---|---|
| `siteMinderAvailabilityWorker.js`, the order | The rows say which nights changed, never to what. The villa is read after the claim, so a change made in between has a row of its own. The lock keeps an older answer from landing after a newer one. |
| `START_VILLAS_FOR_MS`, 40 seconds | The last villa may still take one SiteMinder call of 10 seconds, so a run ends within its minute. |
| `STALE_MS`, 5 minutes | Longer than a run can take, so rows and locks of a run that is still alive are never taken over. |
| `STUCK_WAIT_MS`, 1 hour | A villa that crashes its run cannot do so all day. |
| `availabilityFailure.js`, the type numbers | OTA error types: 4 authentication, 5 authentication timeout, 6 authorization, 12 processing exception, 13 application error. Only a refusal of the message itself is final, because giving up on anything else would leave a booked night on sale. |
| `siteMinderOutboxQueueRepository.js` `ROWS_PER_QUERY` | Aurora DSQL refuses a transaction that changes more than 3,000 rows. |
| the same file, `changedRows` | For `UPDATE` and `DELETE`, TypeORM's raw query returns `[rows, rowCount]` instead of the rows. |
| the same file, `#record` | It only changes rows that are still `PROCESSING`, so a run that was declared stale never overwrites what a later run did. |
| `villaAvailability.js` `UNITS_PER_VILLA` | One villa is one unit: it is either for sale or it is not. |
| the same file, `villaNights` | The same rules as the Channex payload, so a villa is never open on one channel and closed on the other. |
| `villaAvailabilityRepository.js` `read` | It expects the dates sorted, because it uses the first and the last one. |
| `index.js` `problemOf` | It gives the reason to fail the run, so the CloudWatch alarm sees it. |

## What already exists

- `SiteMinderInventoryService.pushAvailability` sends and checks the mapping.
- `domitsNightAvailability.js`, `countActiveBookingsByNight` and the window and calendar readers of Channex, so both channels use the same rules and the same data.
- `nextRetryDelayMs` (the waits) and `IntegrationSyncRepository` (the lock) of the Channex worker.

## Not in scope

- The full sync of a newly linked villa: the next pull request, before go-live.
- Stop sell, other restrictions and rates to SiteMinder: before go-live for stop sell, after it for the rest.
- The EventBridge rule, the alarm and the environment variables: by hand, with `siteminder-availability-schedule.md`.
