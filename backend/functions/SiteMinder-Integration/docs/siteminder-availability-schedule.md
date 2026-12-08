# SiteMinder Availability Schedule

## Purpose

The `SiteMinder-Integration` Lambda sends the availability of changed villas to SiteMinder (#603, step 5). This document describes the EventBridge schedule that runs it. It does not deploy or enable AWS resources by itself.

Why it works this way is in `siteminder-availability-sync-design.md`.

## What One Run Does

Task `push-availability`, every minute:

1. Gives rows back that a crashed run left in `PROCESSING` for five minutes. Rows that were already tried five times or more wait another hour.
2. Takes up to 25 villas with a row in `siteminder_ari_outbox` that is due, the one that waits longest first. It starts no new villa after 40 seconds.
3. Per villa: finds its SiteMinder room type, locks the villa, claims its rows, reads the villa as it is now, and sends those nights as open (`BookingLimit` 1) or closed (0). Nights in the past are left out.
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
| `PropertyHandler` | the host blocks or opens nights |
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

- [ ] A full sync when a villa is linked, and the stop sell of a host, are built (see What Not To Claim). Without them SiteMinder can sell nights that are closed in Domits.
- [ ] The migration has run on `test` and `main`.
- [ ] SiteMinder has given us our own PMS code and login.

1. Confirm the code is deployed to all five Lambdas.
2. Run the manual test event below while `SITEMINDER_AVAILABILITY_ENABLED` is not set. Expect `{ "skipped": true, ... }`.
3. Set `SITEMINDER_AVAILABILITY_ENABLED=true` on `SiteMinder-Integration` first and run the test event again. Expect the counts, all 0. The worker must be able to run before rows are written.
4. Set it on the other four Lambdas. From here on a failing SiteMinder writer also stops a booking or a calendar change of a linked villa.
5. Block a night in the calendar of a linked test villa, run the test event and check the night in SiteMinder. Expect `sent: 1`.
6. Create the EventBridge rule, disabled, and a CloudWatch alarm on the Lambda `Errors` metric.
7. Enable the rule and watch `SITEMINDER_AVAILABILITY_RUN` in the logs.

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

Changes made while it is off are **not** written down, so SiteMinder does not get them later. Close the hotel in SiteMinder while it is off, and send every linked villa again before you turn it back on.

## What Not To Claim

- Do not claim the schedule is running; it is off until the steps above are done.
- Do not claim a stop sell in the Domits calendar closes the night at SiteMinder. Domits treats it as a restriction, and only availability is sent for now.
- Do not claim a newly linked villa gets its availability by itself. Only changes are sent, until the full sync is built.
- Do not claim SiteMinder accepts today's date in every time zone. "Today" is the UTC day; check it in the certification with a villa in Asia.
