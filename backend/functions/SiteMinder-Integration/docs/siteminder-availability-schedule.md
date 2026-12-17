# SiteMinder Availability Schedule

## Purpose

The `SiteMinder-Integration` Lambda sends the availability of changed villas to SiteMinder (#603, step 5). This document describes the EventBridge schedule that runs it. It does not deploy or enable AWS resources by itself.

Why it works this way is in `siteminder-availability-sync-design.md`.

## What One Run Does

Task `push-availability`, every minute:

1. Gives rows back that a crashed run left in `PROCESSING` for five minutes. Rows that were already tried five times or more wait another hour.
2. Takes up to 25 villas with a row in `siteminder_ari_outbox` that is due, the one that waits longest first. It starts no new villa after 40 seconds.
3. Per villa: finds its SiteMinder room type, locks the villa, claims its rows, reads the villa as it is now, and sends those nights as open (`BookingLimit` 1) or closed (0). A night with a stop sell of the host is closed. Nights in the past are left out.
4. Removes sent and skipped rows after 30 days, and failed rows after 90 days.

It answers and logs (`SITEMINDER_AVAILABILITY_RUN`) the counts:

| Count | Meaning |
| ----- | ------- |
| `sent` | SiteMinder has the current state of the villa |
| `skipped` | the villa is not linked to SiteMinder any more, or all its nights passed |
| `busy` | another run has the villa, the next run takes it |
| `retryLater` | a temporary problem, tried again |
| `failed` | SiteMinder refused the message, or the mapping is wrong. Not tried again |
| `errors` | the villa could not be looked up, tried again |
| `needsAttention` | villas someone has to look at. Above 0 the run fails, so CloudWatch shows an error |
| `stoppedEarly` | the run stopped because SiteMinder was not reachable, or because of the 40 seconds |

## Full Sync

SiteMinder only gets changes. The task `full-sync` queues every night of a villa, from today up to the 750 nights SiteMinder takes, and the next `push-availability` run sends them. A villa gets one by itself when it is linked to a room type.

**SiteMinder forbids frequent full syncs** and can suspend the interface for it. They are only for the first setup, or to repair a difference after SiteMinder approved it, and never twice in 24 hours. So there is no schedule for it. Run it by hand when:

- a villa was linked while `SITEMINDER_AVAILABILITY_ENABLED` was off (the link answers `fullSyncQueued: false`)
- availability was off for a while and is turned on again

A villa cannot move to another room type: the link refuses it with `SITEMINDER_VILLA_ALREADY_LINKED`. If a villa really has to move, staff switch the old room type off first, and the new link then queues a full sync for the new room type. Do not do that twice in 24 hours for the same villa.

Use `backend/functions/SiteMinder-Integration/events/siteminder-full-sync.event.json`:

```json
{
  "task": "full-sync",
  "domitsPropertyId": "<the Domits property id, or all>"
}
```

It answers `{ "villas": 1, "queued": 1, "failed": [] }`. It fails when a villa was not queued: either it is not linked to SiteMinder, or queueing it failed. With `all`, one villa that fails does not stop the others. The error lists those villas under `failed`, and the log line `SITEMINDER_FULL_SYNC_FAILED` has the reason. Run `full-sync` again only for the villas in `failed`, not with `all`, because the others already have their full sync for today.

The 750 nights are counted from the day of the sync. A hotel in SiteMinder sells 400 to 750 nights ahead, so a year later the last nights have never been sent.

## What Happens When It Goes Wrong

| `failurereason` | What it means | Tried again | Run fails |
| --------------- | ------------- | ----------- | --------- |
| `SITEMINDER_UNAVAILABLE` | a timeout, a 5xx, a 429 or an answer Domits cannot read | yes, after 1, 2, 4, ... up to 60 minutes | from the fifth try |
| `SITEMINDER_LOGIN` | a SOAP fault or a login error, most likely a wrong password | yes, the same | at once |
| `UNEXPECTED_ERROR` | the database or the code | yes, the same | at once |
| `SITEMINDER_REFUSED` | SiteMinder refused this message. The log line `SITEMINDER_AVAILABILITY_NOT_SENT` has its text | no, `FAILED` | at once |
| `SITEMINDER_UNKNOWN_CODES`, `SITEMINDER_HOTEL_NOT_MAPPED` | the mapping of the villa is wrong | no, `FAILED` | at once |
| `SITEMINDER_ROOM_TYPE_AMBIGUOUS` | the villa has two active room types, so selling both would sell it twice | no, `FAILED` | at once |
| `NOT_LINKED`, `DATES_PASSED` | nothing to send | no, `SKIPPED` | no |
| `LINK_CHANGED` | the villa was linked while the run was busy with it | yes, at the next run | no |
| `DSQL_CONFLICT` | reading the villa lost a race with another write in the database | yes, at the next run | no |

A temporary problem is never given up: giving up would leave a booked night on sale at SiteMinder.

`SITEMINDER_AVAILABILITY_STUCK` in the log names a villa whose rows were left behind by a crashed run after five tries or more. The run fails, the villa is tried again after an hour, and the other villas go on. Look in the log for what happened to that villa in the run before.

**A `FAILED` row can mean a double booking**, because SiteMinder may still sell that night. Find them:

```sql
SELECT id, domitspropertyid, datefrom, dateto, source, failurereason, attemptcount, updatedat
FROM main.siteminder_ari_outbox
WHERE status = 'FAILED'
ORDER BY updatedat DESC;
```

Fix the cause, then send the nights again. The worker reads the villa as it is now, so this is always safe:

```sql
UPDATE main.siteminder_ari_outbox
SET status = 'PENDING', nextattemptat = NULL
WHERE id = '<id>' AND status = 'FAILED';
```

## Prerequisites

- Everything in the Prerequisites of `siteminder-reservations-schedule.md`: both tasks are the same Lambda.
- Reserved concurrency **2**, not 1: the two tasks may run at the same time. Two availability runs at once are safe, because each villa is locked.
- The migration `20261201_siteminder_ari_outbox.sql` has run on `test` and `main` (`docs/internal/tools/dsql_siteminder_ari_outbox_runbook.md`).

## Required Environment Variables

On `SiteMinder-Integration`, next to the ones for the reservations:

```text
SITEMINDER_AVAILABILITY_ENABLED=true
```

The same variable also turns on writing the rows, so it must be `true` on **all five** Lambdas that change availability:

| Lambda | What it writes |
| ------ | -------------- |
| `General-Bookings-CRUD-Bookings-develop` | Domits bookings and cancellations |
| `PropertyHandler` | the host blocks or opens nights, or sets a stop sell |
| `ChannelManagement` | bookings from Channex |
| `UnifiedMessaging` | bookings from Channex |
| `SiteMinder-Integration` | bookings from SiteMinder, and the worker itself |

A Lambda without it sends nothing and gives no error, so SiteMinder keeps selling nights that are gone. Each Lambda logs `SITEMINDER_AVAILABILITY_SWITCH` with its value after a cold start: check all five.

## EventBridge Rule

Suggested rule name:

```text
domits-siteminder-availability-rate-1-minute
```

Schedule expression:

```text
rate(1 minute)
```

Target: `SiteMinder-Integration` Lambda

Target input:

```json
{
  "task": "push-availability"
}
```

## Enablement Steps

Before you start, this must be done:

- [x] A full sync when a villa is linked is built (see Full Sync).
- [x] A stop sell of the host closes the night at SiteMinder.
- [ ] "Today" is the UTC day. Check in the certification what SiteMinder does with a villa east of UTC (its today can already be yesterday there), and with one west of UTC: after UTC midnight the night that is still tonight there is left out, so a late booking for tonight does not close it.
- [ ] Nights that come within reach after the full sync are sent too (see the end of Full Sync), or the villas are checked within a year.
- [ ] The migration has run on `test` and `main`.
- [ ] SiteMinder has given us our own PMS code and login.

1. Confirm the code is deployed to all five Lambdas.
2. Run the manual test event below while `SITEMINDER_AVAILABILITY_ENABLED` is not set. Expect `{ "skipped": true, ... }`.
3. Set `SITEMINDER_AVAILABILITY_ENABLED=true` on `SiteMinder-Integration` first and run the test event again. Expect the counts, all 0. The worker must be able to run before rows are written.
4. Set it on the other four Lambdas. From here on a failing SiteMinder writer also stops a booking or a calendar change of a linked villa.
5. Run `full-sync` with `all` (see Full Sync). A villa linked while `SITEMINDER_AVAILABILITY_ENABLED` was off got no full sync, because the writer wrote nothing then. Expect `failed: []`. A villa linked after step 3 already got its full sync when it was linked, and SiteMinder forbids two in 24 hours. If there is one, run `full-sync` per villa for the others instead of `all`.
6. Run the test event until every queued night was sent: the query in step 3 of "To turn it back on" under Rollback / Disable must return no rows. Step 5 queued every linked villa, and one run sends at most 25 villas, so the counts are higher than 1 here.
7. Block a night in the calendar of a linked test villa, run the test event and check the night in SiteMinder. Expect `sent: 1`.
8. Create the EventBridge rule, disabled, and a CloudWatch alarm on the Lambda `Errors` metric.
9. Enable the rule and watch `SITEMINDER_AVAILABILITY_RUN` in the logs.

## Manual Lambda Test Event

Use `backend/functions/SiteMinder-Integration/events/siteminder-push-availability.event.json`:

```json
{
  "task": "push-availability"
}
```

## Rollback / Disable

1. Disable the EventBridge rule.
2. Remove `SITEMINDER_AVAILABILITY_ENABLED` from all five Lambdas.

Changes made while it is off are **not** written down, so SiteMinder does not get them later. Close the hotel in SiteMinder while it is off. To turn it back on:

1. Set `SITEMINDER_AVAILABILITY_ENABLED=true` again and enable the EventBridge rule.
2. Ask SiteMinder for a full sync, then run `full-sync` with `all`.
3. Wait until every queued night was sent. Check it in the DSQL Query Editor; the query must return no rows:

   ```sql
   SELECT status, COUNT(*) FROM main.siteminder_ari_outbox WHERE status IN ('PENDING', 'PROCESSING') GROUP BY status;
   ```

   `villas: 0` in the `SITEMINDER_AVAILABILITY_RUN` log line is not enough: a villa that waits for a retry or for the one-hour slow-down also gives 0. A villa that keeps failing shows up as `needsAttention`; fix it first.
4. Only then open the hotel in SiteMinder again.

## What Not To Claim

- Do not claim the schedule is running; it is off until the steps above are done.
- Do not claim minimum stay, maximum stay, closed to arrival or closed to departure reach SiteMinder. Only open and closed nights are sent.
- Do not claim today's night is right in every time zone, see the Enablement Steps.
