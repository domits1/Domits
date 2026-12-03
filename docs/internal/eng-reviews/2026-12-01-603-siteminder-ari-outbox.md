# feat: SiteMinder ARI outbox table and writer #603

Pull request: not opened yet (branch `feature/603-siteminder-ari-outbox`)
Issue: #603
Reviewed commits: 43f61a62f (table), fc1c57526 (writer)
Result: no blocking findings. Each commit was reviewed as a staged diff before it was made.

Step 2 of sending Domits availability to SiteMinder, as agreed with Enes on 23 November 2026. The plan is in `backend/functions/SiteMinder-Integration/docs/siteminder-availability-sync-design.md`. Nothing calls the writer yet: the write sites move to it in step 3 (the fan-out).

```
 write site (step 3, not in this PR)
        │ enqueueAriChange(manager, change)      inside the caller's transaction
        ▼
 SiteMinderAriOutboxWriter
   SITEMINDER_AVAILABILITY_ENABLED != "true"  ──▶ nothing, no table read
   no "availability" in changeTypes            ──▶ nothing, no table read
   whole range before today                    ──▶ nothing, no table read
   villa without an ACTIVE SiteMinder room type ──▶ nothing
        │ otherwise: start clipped to today
        ▼
 SiteMinderAriOutboxRepository.insert  ──▶ siteminder_ari_outbox (PENDING, 0 attempts)
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (8/10) | `.shared/channelManagement/services/siteMinderAriOutboxWriter.js`, `throw new Error("dateFrom and dateTo must be dates in YYYY-MM-DD form.")` | The writer runs inside the booking transaction, so an unreadable date rolls the booking back. | Accepted: every write site builds its dates from a `Date` (`bookingAvailabilityChange`, the calendar override), so the case does not happen today; dropping the change silently would leave SiteMinder selling a closed night. It only runs while the kill switch is on. |
| P3 (7/10) | the same file, `if (!this.isEnabled()) return false;` | The switch is read per Lambda. Every Lambda that runs a write site (bookings, PropertyHandler, and the Lambdas that import external bookings: ChannelManagement and SiteMinder-Integration) needs `SITEMINDER_AVAILABILITY_ENABLED=true`, or SiteMinder misses part of the changes. | Accepted: the worker pull request (step 4) adds the switch to the runbook with the list of Lambdas. Until then nothing calls the writer. |
| P3 (7/10) | `siteMinderAriOutboxRepository.js`, the migration and the runbook | With the switch on and the table missing, every booking on a linked villa fails. | Accepted: the runbook says to apply the migration before step 3 is deployed, and to roll back only while the switch is off everywhere. |
| P4 (6/10) | the writer, `import { CHANNEX_ARI_CHANGE_TYPE } ...` and `const SITEMINDER_CHANNEL = "SITEMINDER";` | The change type comes from a Channex-named constant, and the channel name repeats `SiteMinder-Integration/util/siteMinderConfig.js`, which `.shared` cannot import. | Accepted: the values are the same strings the write sites send. Moving the change types into `ariChangeConstants.js` can come with the fan-out, which touches those imports anyway. |
| P4 (5/10) | the writer, `isLinkedToSiteMinder` | A room type stays `ACTIVE` when the SiteMinder account is disconnected, so rows are still written. | Accepted: the same as the Channex writer. The worker fails those rows with a mapping code (design, failure modes). |

## Failure modes

| Code path | Realistic failure | Test | Handling | Visible to the user |
|---|---|---|---|---|
| writer | kill switch off | yes | no row, no read | no |
| writer | villa not linked | yes | no row | no |
| writer | change wholly in the past | yes | no row, no read | no |
| writer | unreadable date | yes | throws, the transaction rolls back | yes, the caller gets the error |
| repository | unknown source, bad date, empty villa id | yes | throws before any query | yes, the caller gets the error |
| table | missing while the switch is on | no (manual) | the insert fails, the transaction rolls back | yes; the runbook orders the migration first |

Mutation checks, each applied, red, then restored: no kill switch, no availability filter, no clip to today, no ACTIVE filter, any value turning the switch on, no source check, a past range written. Seven of seven caught. The table test caught four of four: another default status, a changed index, a smoke query on the wrong column, a COMMIT in a smoke block.

## What already exists

- `ChannexAriOutboxWriter` is the model: same transaction rule, same past-date rule, same mapping check shape.
- `isoDateToCalendarInt` from `channexAriDateUtils.js` reads the dates.
- `ARI_CHANGE_SOURCE` (step 1) is the list the repository checks the source against.
- `ormConsistencyTestHelpers.js` (#4048) checks the entity, `schema.psql` and both migration files against each other.

## Not in scope

- The fan-out and the write sites (step 3), and the worker with its EventBridge rule (step 4).
- Applying the migration to `test` and `main`: by hand with the runbook, after this pull request is merged.
- Rates and restrictions to SiteMinder.
