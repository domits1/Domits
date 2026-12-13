# Truvi Screening Schedule

## Purpose

The `Truvi-Integration` Lambda screens paid upcoming bookings that have no Truvi result yet and saves the result in `guest_risk_assessment` (#3371). This document describes the EventBridge schedule that runs it. It does not deploy or enable AWS resources by itself.

## Repo Deployment Pattern

`.github/workflows/deploy.yml` only updates the Lambda code. EventBridge rules, environment variables, permissions and secrets are set up by hand in the AWS Console, following this document.

`backend/functions/Truvi-Integration/.deployment-disabled` keeps the deploy workflow away from this function. Remove it in a separate pull request once the Lambda and its permissions exist.

## What One Run Does

1. Lists up to `limit` bookings (default 10, max 50) with status `Paid`, an arrival date in the future and either no row in `guest_risk_assessment` or a `RETRY` row. New bookings come first, then the `RETRY` rows, the one tried longest ago first.
2. Sends each booking to Truvi (`POST /verificationRequests`) and maps the answer to `PASSED`, `FLAGGED`, `FAILED` or `ERROR`. A booking Domits cannot send (no property location, no host email, no full guest name, no email or phone, an unknown country or no street) is saved as `SKIPPED` without a Truvi call, so it is not tried every run. `ERROR` is only used for an answer from Truvi, and `FAILED` only when Truvi rejected the guest. Only these refusals of the booking data (`TruviInputError` in `util/truviMapper.js`) are saved as `SKIPPED`; any other error, such as a failed secret read, a wrong `extendedAmount` or a bug, is not saved, fails the run and the booking is tried again.
   A booking imported from another channel (Channex or SiteMinder) has no guest email or phone and no Domits account: its `guestid` is `CHANNEX_GUEST:<id>` or `SITEMINDER_GUEST:<id>`. The run sees the colon, does not call `GetUserInfo` and saves `SKIPPED`, so these guests are not screened and the host sees "Not screened".
   When `GetUserInfo` cannot be read for a guest or a host, the run fails and the booking goes behind the others: a new booking gets a `RETRY` row with `failedattempts` 0, and a row that already waits only gets a new `updatedat`. These tries are not counted, so an outage of `GetUserInfo` never turns bookings into `ERROR`.
3. Saves the result. A booking whose Truvi call timed out, got a 5xx, a 408 or a 429 gets a `RETRY` row with `failedattempts` one higher, so it waits behind new bookings and the next run tries it again. After the fifth failed try the run saves `ERROR` with the fixed message, counts it in `gaveUp`, and fails that run once so it shows in CloudWatch. A 401 or 403 means the subscription key is wrong: it is not saved and not counted, because otherwise a wrong key would give every booking an `ERROR`; the booking is tried again and `retryLater` goes up.
   The retry sends the same `echoToken`, because it is derived from the booking id. If the first call did reach Truvi, Truvi answers `400 echoToken (...) already exists from a previous request` with the earlier `verificationId`. The run then reads that verification (`GET /v1/verificationRequests/{id}`) and saves its result, so a booking never gets two Truvi verifications. The same happens when the Truvi call worked but saving the result failed.
   The token is `createEchoToken(bookingId)` in `util/truviMapper.js`: a UUID-shaped sha256 of `domits:truvi:create:<bookingId>`. Only the create uses it. Modify and cancel send a random `echoToken`, because each of those requests is new for Truvi.
   This is on purpose: screening the same booking again later also gives back its first verification, not a new one.
   The read is the only call under `/v1`. Create, modify and cancel use `/verificationRequests` directly on `TRUVI_BASE_URL`, but Truvi serves the read at `/v1/verificationRequests/{id}`, so `getVerification` in `data/truviApiClient.js` adds `/v1` itself. This path was checked in the sandbox for #3632: the same booking screened twice gave back the same `verificationId` and status.
4. Fails the run (so CloudWatch shows an error) when a booking could not be handled at all, for example when the database is down.

Truvi gets dates without a time, so the run sends the UTC day of `arrivaldate` and `departuredate`. Bookings made with a date (`2026-12-01`) are stored at UTC midnight, so their day is exact. The booking API also accepts a numeric timestamp (`bookingDateParser.js`, used by `BookingSend.js` in the web app), and a timestamp that is not at UTC midnight, such as a local midnight in the Netherlands, can land on the day before. The run still screens it, because a skipped booking would never be protected, but it counts it in `notUtcMidnight` in the summary and logs `{"event":"TRUVI_DATE_NOT_UTC_MIDNIGHT","bookingId":"..."}`. Check those bookings by hand before turning the schedule on for production.

## What One Cancel Run Does

With `"task": "cancel-cancelled-bookings"` the same Lambda handles cancelled bookings instead:

1. Lists up to `limit` Truvi rows in `guest_risk_assessment` that have a `providerassessmentid`, whose booking has status `Cancelled` or `Canceled`, and whose status is not `CANCELLED` or `CANCEL_REFUSED` yet.
2. Sends `PUT /verificationRequests/cancel` with the verification id and the booking id as reservation id.
3. Saves `CANCELLED` on a 200, and also on `already cancelled` (a retry of a request that went through).
4. Saves `CANCEL_REFUSED` with the reason when Truvi cannot cancel anymore: the check-in has passed, the verification is screening only, or Truvi does not know it. These rows are not tried again.
5. Leaves the row for the next run on a timeout or a 5xx, and sets only `updatedat`, so the row moves to the back of the list (the query sorts on `updatedat` ascending).
6. Fails the run on any other 4xx, because then the request or the key is wrong, and moves the row to the back of the list. The row keeps its status. A 400 also raises `failedattempts` by one. After the third 400 for the same booking, the run stops: it saves `CANCEL_REFUSED` with `Truvi refused the request with status <status>` and counts it in `gaveUp`. Truvi did not cancel that verification, so check those rows by hand (see "Failed Attempts" below).

## Prerequisites

- The `guest_risk_assessment` migrations have run in the target database: `20261012_create_guest_risk_assessment.sql` and `20261104_guest_risk_assessment_failed_attempts.sql`. The entity reads `failedattempts`, so every Truvi run fails until the second one has run.
- A Lambda named `Truvi-Integration` exists (Node.js 22, ESM) with the `database` layer, like the other DSQL Lambdas.
- The Lambda role can:
  - `secretsmanager:GetSecretValue` on `domits/truvi/subscription-key` (eu-north-1)
  - `ssm:GetParameter` on `/aurora/dsql/*`
  - `dsql:DbConnectAdmin`
  - `lambda:InvokeFunction` on `GetUserInfo` (guest and host email)
- Timeout: 3 minutes. One run with `limit` 10 makes at most 10 Truvi calls of at most 10 seconds each.

## Required Environment Variables

```text
TRUVI_SCREENING_ENABLED=true
TRUVI_EXTENDED_AMOUNT=<250 | 500 | 1000 | 10000 | 50000>
TRUVI_BASE_URL=<the production URL from Truvi, or https://developer.api.truvi.com/screen-and-protect-sandbox>
```

Optional:

```text
TRUVI_SECRET_NAME=domits/truvi/subscription-key
```

`TRUVI_BASE_URL` has no default. Without it, or without `https://`, every run fails with a clear error once `TRUVI_SCREENING_ENABLED` is `true`, so a production Lambda never screens against the sandbox by accident.

Safety behavior:

- `TRUVI_SCREENING_ENABLED` switches both tasks. If it is not exactly `true`, the run returns `{ "skipped": true }` without reading the secret, the database or calling Truvi.
- An event with another task than `screen-pending-bookings`, `cancel-cancelled-bookings` or `modify-changed-bookings` returns 400 and does nothing.
- A missing or invalid `TRUVI_EXTENDED_AMOUNT`, or a missing or non-https `TRUVI_BASE_URL`, fails the run before any Truvi call.

## What One Modify Run Does

With `"task": "modify-changed-bookings"` the Lambda sends date changes to Truvi:

1. Lists up to `limit` Truvi rows with a verification id and status `PASSED`, `FLAGGED` or `FAILED`, whose booking is not cancelled, whose check-out is still in the future, and whose `arrivaldate`/`departuredate` in `guest_risk_assessment` differ from the booking (or are still empty).
2. A row with empty dates only gets the current booking dates saved, without a Truvi call. This is only for rows screened before the screening run saved the dates it sent; a new screening already stores the dates of the create request, so a date change right after it is sent to Truvi.
3. When the dates differ on the day, sends `PUT /verificationRequests` with both new dates (Truvi only accepts the dates, it does not screen again).
4. Saves the new dates on a 200, so the booking is not sent again.
5. When Truvi refuses (check-in or check-out in the past, verification cancelled or unknown), saves the new dates with the reason in `errormessage`, so it is not sent again. Truvi then still has the old dates; a non-empty `errormessage` on the row means the stored dates were refused.
6. Leaves the row for the next run on a timeout or a 5xx, and fails the run on any other 4xx. In both cases `updatedat` is set to now, so the row moves to the back of the list (the query sorts on `updatedat` ascending) and a row that keeps failing does not block newer date changes. Truvi's error text is not saved for these rows.
7. Counts an unexpected 400 in `failedattempts`. After the third one for the same date change, the run stops sending it: it saves the new dates with `Truvi refused the request with status <status>` in `errormessage`, like a refusal, and counts it in `gaveUp`. Truvi still has the old dates. A later date change of the booking is sent again.

Uses the `arrivaldate` and `departuredate` columns of `guest_risk_assessment` (in the create migration of #3555).

## What Goes Into `errormessage`

Truvi's error text can repeat what we sent, guest names and contact details included, so it is never saved, and it is not put in the run summary either, because a failed run writes that summary to CloudWatch (`index.js`). `util/truviErrorMessage.js` writes a fixed message instead:

| Truvi answer | Saved message |
| ------------ | ------------- |
| No answer (timeout or network error) | `Truvi did not answer` |
| 5xx | `Truvi failed with status <status>` |
| 400 with a reason the run knows, such as `can no longer be cancelled` | `Truvi refused: <that reason>` |
| Any other 4xx | `Truvi refused the request with status <status>` |

The screening run also saves its own messages for bookings it does not send, such as `Property has no location`. These come from our code, not from Truvi.

## Failed Attempts

`failedattempts` counts the unexpected 400 answers (a 400 the run does not know as a refusal) since the last saved result of a modify or cancel run. Every saved result empties it. Only a 400 counts, because only a 400 is about this one request. A 401, 403 or 429 is about the key or the rate limit and would hit every row, so it fails every run and shows in CloudWatch without giving up on any row. A timeout or a 5xx is Truvi's problem and is counted in `retryLater`. All of these rows stay in the list and are tried again in the next runs.

After 3 unexpected 400 answers the run gives up on that request, so the same wrong request is not sent every 15 minutes:

| Run | What is saved | Summary |
| --- | ------------- | ------- |
| Modify | the new dates, `errormessage` = `Truvi refused the request with status <status>` | `gaveUp` |
| Cancel | status `CANCEL_REFUSED`, the same `errormessage` | `gaveUp` |

The run still fails that last time, so it is visible in CloudWatch. To find these rows (a screening `ERROR` can carry the same message, so it is left out):

```sql
SELECT id, status, errormessage, updatedat
FROM main.guest_risk_assessment
WHERE provider = 'truvi' AND status <> 'ERROR' AND errormessage LIKE 'Truvi refused the request with status%';
```

Look up the booking in Truvi with its `bookingId`. To try a cancel again after the cause is fixed, set its `status` back to the screening status it had (`PASSED`, `FLAGGED` or `FAILED`); to try a date change again, set `arrivaldate` and `departuredate` back to the dates Truvi still has. Do not set them to `NULL`: the modify run then only saves the booking dates, without calling Truvi.

## EventBridge Rule

Suggested rule name:

```text
domits-truvi-screening-rate-15-minutes
```

Schedule expression:

```text
rate(15 minutes)
```

Target: `Truvi-Integration` Lambda

Target input:

```json
{
  "task": "screen-pending-bookings",
  "limit": 10
}
```

Cancel rule:

```text
domits-truvi-cancel-rate-15-minutes
rate(15 minutes)
```

Target input:

```json
{
  "task": "cancel-cancelled-bookings",
  "limit": 10
}
```

Modify rule:

```text
domits-truvi-modify-rate-15-minutes
rate(15 minutes)
```

Target input:

```json
{
  "task": "modify-changed-bookings",
  "limit": 10
}
```

Truvi only accepts a cancel up to the check-in day (until 12:00 UTC the day after). A booking cancelled later ends as `CANCEL_REFUSED`.

## Enablement Steps

Before you start, this must be done:

- [x] Bookings that keep getting an answer the run tries again (a timeout, a 5xx, a 408 or a 429) are capped: they get a `RETRY` row with an attempt count, move behind new bookings, and stop after five tries (step 3 of "What One Run Does"). A 401 or 403 is not counted, see step 4 below.

1. Confirm the Truvi code is deployed to the `Truvi-Integration` Lambda.
2. Set the environment variables, with `TRUVI_SCREENING_ENABLED=false` first.
3. Run the manual test event below. Expect `{ "skipped": true, ... }`.
4. Set `TRUVI_SCREENING_ENABLED=true` and run the test event again. Expect a summary with `listed`, `saved`, `retryLater`, `rejected`, `notUtcMidnight` and an empty `errors` list. `retryLater` must be 0: anything else means Truvi refused the key (401, 403), limited the rate (429) or did not answer, so stop and check before going on.
5. Check the new rows in `guest_risk_assessment`.
6. Create the EventBridge rule with the target input from this document, disabled.
7. Enable the rule and watch the CloudWatch logs of the first runs.
8. Set `GUEST_SCREENING_VISIBLE=true` on the `General-Bookings-CRUD-Bookings-develop` Lambda, so hosts get the result with their reservations. Do this after step 7: while the schedule is off, every paid upcoming booking would stay `PENDING` for the host.

## Switching From Sandbox To Production

The sandbox and production have their own URL and can have their own subscription key. A verification made in the sandbox does not protect anyone, so a booking screened in the sandbox still needs a production screening.

1. Get the production URL and the production subscription key from Truvi.
2. Store the key in its own secret, for example `domits/truvi/production`, as `{"subscriptionKey": "..."}`. Do not overwrite the sandbox secret, so you can go back.
3. Disable the EventBridge rule and set `TRUVI_SCREENING_ENABLED=false`.
4. List the rows in `main.guest_risk_assessment` that the sandbox runs made. Their `providerassessmentid` is a sandbox id, and the modify and cancel runs would send it to production. Save a copy of them, then delete them, so the screening run picks those bookings up again.
5. Set `TRUVI_BASE_URL` to the production URL and `TRUVI_SECRET_NAME` to the production secret.
6. Set `TRUVI_SCREENING_ENABLED=true` and run the test event with `"limit": 1`. Check that the row has a new `providerassessmentid`. If Truvi answers `already exists from a previous request`, stop: production knows the `echoToken` of that booking, so ask Truvi before going on.
7. Enable the rule and watch the first runs.

Rollback: disable the rule, set `TRUVI_SCREENING_ENABLED=false`, and set `TRUVI_BASE_URL` and `TRUVI_SECRET_NAME` back to the sandbox values. Rows made in production stay; do not send them to the sandbox.

## Manual Lambda Test Event

Use `backend/functions/Truvi-Integration/events/truvi-screen-pending-bookings.event.json` for screening, `truvi-cancel-cancelled-bookings.event.json` for cancellations and `truvi-modify-changed-bookings.event.json` for date changes:

```json
{
  "task": "screen-pending-bookings",
  "limit": 10
}
```

## Rollback / Disable

1. Disable the EventBridge rule.
2. Set `TRUVI_SCREENING_ENABLED=false`.
3. If it stays off, set `GUEST_SCREENING_VISIBLE=false` on the `General-Bookings-CRUD-Bookings-develop` Lambda. Otherwise new bookings stay `PENDING` for the host.

Saved results stay in `guest_risk_assessment`. Deleting a row makes the next run pick the booking up again, but Truvi then returns the first verification of that booking (same `echoToken`), so the guest is not screened again.

## What Not To Claim

- Do not claim production screening is enabled; it only is when `TRUVI_BASE_URL` is the production URL from Truvi.
- Do not claim screening happens at booking time; it runs every 15 minutes.
- Do not claim guests from Airbnb, Booking.com or another channel are screened; Domits has no contact details for them.
- Do not claim guest, listing or amount changes are sent to Truvi; Truvi only accepts new dates on a modify.
- Do not claim a date change is sent at once; it is picked up within 15 minutes.
- Do not claim a cancelled booking keeps its screening status; the row status becomes `CANCELLED` or `CANCEL_REFUSED`.
- Do not claim Truvi webhooks are handled.
