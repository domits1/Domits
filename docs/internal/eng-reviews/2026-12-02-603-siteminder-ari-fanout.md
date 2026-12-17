# feat: send availability changes to Channex and SiteMinder through one fan-out #603

Pull request: not opened yet (branch `feature/603-siteminder-ari-fanout`, on top of #4094; it is opened against acceptance once #4094 is merged)
Issue: #603
Reviewed commits: b5bc1babc (AriChangeFanout), 4291f99cb (write sites)
Result: no blocking findings. Each commit was reviewed as a staged diff before it was made.

Step 3 of sending Domits availability to SiteMinder, as agreed with Enes on 23 November 2026 (decisions 3 and 4 of `backend/functions/SiteMinder-Integration/docs/siteminder-availability-sync-design.md`).

```
 reservationRepository            ─┐
 channexExternalBookingImport...   ├─ enqueueAriChange(manager, change)   inside the write's own transaction
 propertyCalendarOverrideRepository┘
        │
        ▼
 AriChangeFanout
        ├─▶ ChannexAriOutboxWriter.enqueueChannexAriChange   (unchanged)  ──▶ channex_ari_outbox
        └─▶ SiteMinderAriOutboxWriter.enqueueAriChange       (#4094)      ──▶ siteminder_ari_outbox
                                                                             only with SITEMINDER_AVAILABILITY_ENABLED=true
 an error from either writer goes to the caller, so the booking or calendar change rolls back with it
```

## Rollout order

The SiteMinder writer runs inside the caller's transaction. Once the switch is on, any failure there (the room type read, or a missing table) rolls back the host's whole save, the Channex row included. So the order is (Enes, on #4094):

1. Apply `20261201_siteminder_ari_outbox.sql` on `test` and `main` (runbook `docs/internal/tools/dsql_siteminder_ari_outbox_runbook.md`).
2. Deploy this pull request. With the switch off, nothing changes.
3. Turn on `SITEMINDER_AVAILABILITY_ENABLED` in all five Lambdas listed below, together with the worker of step 4.

`propertyPricingRepository.js`, `propertyAvailabilityRestrictionRepository.js` and `channexMappingService.js` keep the Channex writer: they send rates, restrictions or the Channex full sync, and SiteMinder gets those later.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (8/10) | `.shared/channelManagement/services/siteMinderAriOutboxWriter.js` (#4094), now called from every write site | The kill switch is read in the Lambda that runs the write. The write sites run in five Lambdas: General-Bookings-CRUD-Bookings-develop and PropertyHandler, and through `ChannexExternalBookingImportRepository` also ChannelManagement, UnifiedMessaging (`integrationService.js`) and SiteMinder-Integration. A Lambda without the switch silently sends nothing to SiteMinder. | Accepted for this pull request: with the switch off everywhere nothing changes. The worker pull request (step 4) lists the five Lambdas in the runbook, and the switch is turned on in all of them at once, after the migration. |
| P2 (7/10) | the same, inside the booking transaction | With the switch on and `siteminder_ari_outbox` missing, every booking, calendar change and import on a villa linked to SiteMinder fails. | Accepted: the runbook of #4094 says to run the migration before this pull request is deployed, and the switch stays off until then. |
| P3 (7/10) | `reservationRepository.js` and `channexExternalBookingImportRepository.js` | The parameter `channexChanges` and the variable `channexChange` keep their names, although the change now goes to both channels. | Accepted: renaming them touches every caller (`bookingService`, `reservationController`, the import services) for no behaviour change. Decision 3 of the design: each write site only swaps the object it gets. The comments that said "must reach Channex" now say Channex and SiteMinder. |
| P2 (8/10) | `.shared/channelManagement/services/siteMinderAriOutboxWriter.js` `enqueueAriChange` (Enes, on #4121) | The dates were read before the SiteMinder link was checked, and only as exact `YYYY-MM-DD`, while the Channex writer reads the first ten characters. With the switch on, a date Channex accepts would roll back the save of a host without SiteMinder. | Fixed: the dates are read like Channex does (`slice(0, 10)`), and an unreadable date only throws after the link check, so only a villa linked to SiteMinder can fail on it. Tests for a date with a time part, and for an unreadable date with and without a link. |
| P2 (8/10) | the same writer, the switch (Enes, on #4121) | The switch must be on in five Lambdas, and a mixed state silently lets nights oversell, with nothing in the logs to show it. | Fixed: the first writer a Lambda builds logs `SITEMINDER_AVAILABILITY_SWITCH` once, with `enabled` and the raw value, so CloudWatch shows the state of every Lambda after a cold start. |
| P4 (6/10) | `.shared/channelManagement/services/ariChangeFanout.js` | `enqueueAriChange` returns `{ channex, siteMinder }`, and no write site reads it. | Accepted: it costs nothing and lets a later caller log what was written. |

## Failure modes

| Code path | Realistic failure | Test | Handling | Visible to the user |
|---|---|---|---|---|
| fan-out | the Channex writer fails | yes, `ariChangeFanout.test.js` | SiteMinder is not called, the error goes to the caller, the transaction rolls back | yes, the caller gets the error |
| fan-out | the SiteMinder writer fails | yes, in `ariChangeFanout.test.js` and, for the host's calendar save with the real fan-out and writer and the switch on, in `calendar-overrides-outbox.test.js` (the room type read fails, the table is missing) | the error goes to the caller, the transaction rolls back with the Channex row, and the save returns nothing | yes, the host gets the save error |
| write sites | a site still calls the old Channex writer | yes, the five write site tests inject the fan-out; with the old writer 12 of them failed | the build fails | no, it never ships |
| SiteMinder import | a booking that came from SiteMinder writes a SiteMinder row | no, by design | the worker (step 4) sends the new availability back, which SiteMinder expects after every reservation | no |

Mutation checks on Enes's two points, each applied, red, then restored: dates read strictly again, the throw before the link check, logging on every construction, and a wrong `enabled` in the log. Four of four caught.

Mutation checks on the fan-out, each applied, red, then restored: SiteMinder before Channex, a swallowed SiteMinder error, SiteMinder skipped, a swallowed Channex error. Four of four caught. For the calendar save failure path: the fan-out swallowing the SiteMinder error, the writer swallowing the room type read error, the writer swallowing the insert error, and the calendar save ignoring the outbox error. Four of four caught.

## What already exists

- `ChannexAriOutboxWriter` is unchanged and still called first, so what Channex gets does not change.
- `SiteMinderAriOutboxWriter` (#4094) already filters on the switch, the availability type, past dates and the SiteMinder mapping, so the fan-out does not repeat those checks.

## Not in scope

- The worker task `push-availability` and its schedule (step 4).
- Rates and restrictions to SiteMinder, and moving pricing, restrictions and the Channex full sync to the fan-out.
- The SiteMinder go-live full sync.
