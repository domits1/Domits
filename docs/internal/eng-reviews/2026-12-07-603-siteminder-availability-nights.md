# feat: the SiteMinder outbox queue and the nights of a villa #603

Pull request: #4191
Issue: #603
Reviewed commits: the two commits of this branch, each reviewed as a staged diff before it was made
Result: no blocking findings

First half of step 4, the worker that sends Domits availability to SiteMinder. It is split because the whole step is about 1360 lines. Nothing calls this code yet; the second half adds the worker and the Lambda task. Steps 1 to 3 are #4059, #4094 and #4121, and the plan is in `backend/functions/SiteMinder-Integration/docs/siteminder-availability-sync-design.md`.

```
 siteminder_ari_outbox ──▶ SiteMinderOutboxQueueRepository     which villas and which nights
 windows, calendar, bookings ──▶ VillaAvailabilityRepository   the villa as it is now
                                        │
                                        ▼
                     villaAvailability.js: datesOfRows ─▶ villaNights ─▶ toAvailabilityItems
                                        │
                                        ▼
                     the worker (second half) ──▶ SiteMinder
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (7/10) | backend/functions/SiteMinder-Integration/util/villaAvailability.js `buildCalendarOverrideMap`, `countActiveBookingsByNight` | The SiteMinder Lambda uses functions from files named after Channex. | Accepted: they hold the Domits rules, not Channex rules, and a copy could drift. A property-based test compares the result with what Channex gets for random windows, blocks and bookings. |
| P3 (6/10) | the same file | A stop sell of the host does not close a night. | Accepted here: Domits treats it as a restriction (`propertyController.js:135`), and Channex gets it as one too. It has to reach SiteMinder before go-live, with the restrictions. |
| P3 (6/10) | backend/functions/SiteMinder-Integration/data/siteMinderOutboxQueueRepository.js `WHERE id = ANY($6::uuid[])` | The ids of this table are UUIDs, while the Channex outbox has text ids, so the query could not be copied as it is. | Fixed with the cast. Not run against a real DSQL yet, because the migration has not run; the first manual run in the runbook of the second half shows it. |
| P2 (8/10) | the same file, `claim` and `recoverStale` | Both changed all matching rows in one update. Above the 3,000 rows DSQL allows in one transaction, the update is refused on every run, so the villa, or with `recoverStale` the whole worker, gets stuck. Found by Rakib for `claim`. | Fixed: a thousand rows at a time, like `cleanup`. `claim` takes the oldest first and the next run takes the rest. The worker reads the villa as it is now, so sending the nights in parts is safe. |
| P4 (6/10) | the same file | Its queries look like those of `channexAriOutboxRepository.js`. | Accepted: this queue has no change types, call limits or quiet period, and sharing one class would tie the two channels together (decision 2 of the design). |

## Failure modes

| Code path | Realistic failure | Test | Handling | Visible to the user |
|---|---|---|---|---|
| queue | a run that was declared stale records its result late | yes | only rows that are still `PROCESSING` change | no |
| queue | a run crashes after the claim | yes | `recoverStale` gives the rows back | no |
| queue | a villa has more waiting rows than one DSQL transaction may change | yes | a thousand rows per query, the rest in the next run | no |
| nights | the bookings or the calendar cannot be read | yes | the error goes up, so a villa is never sent as open on half the facts | yes, through the worker |
| nights | rows waited until their nights passed | yes | those nights are left out | no |
| nights | SiteMinder and Channex get a different answer | yes, property-based | the build fails | no, it never ships |

Broken on purpose, each applied, red, then restored: the queue (5) and the nights (7). All caught.

## What already exists

- `domitsNightAvailability.js` (#4059) and the window, calendar and booking readers of Channex.
- `SITEMINDER_ARI_OUTBOX_STATUS` and the writer (#4094).

## Not in scope

- The worker, the Lambda task and the runbook: the second half.
