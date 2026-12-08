# feat: give the host the Truvi result with their reservations #3371

Pull request: #<number>
Issue: #3371
Reviewed commit: the staged diff on top of 18f8bb965
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (8/10) | util/guestScreeningStatus.js:13 `const STATUS_FOR_HOST = new Map([` | The status words are the ones the Truvi run saves, copied by hand. If that run renames one, the host silently sees nothing. | Fixed: the test reads `SCREENING_STATUS` and `RETRY_STATUS` from `Truvi-Integration` and fails when they no longer match. |
| P3 (7/10) | util/guestScreeningStatus.js:42 `assessment.flaggedReason` | The reason is the text Truvi gives about a guest, and the host now gets it. | Accepted: Ilan and Stefan want the host to see the screening details (3 December). It stays off until `GUEST_SCREENING_VISIBLE` is set, and the privacy policy has to be checked before that. |
| P3 (6/10) | data/guestScreeningRepository.js:20 `booking.property_id IN (:...propertyIds)` | No index on `booking` starts with `property_id`, so this can read the whole table. | Accepted: it is one extra query per page load, and `readByHostId` already does the same read once per property. |

## Why the code is like this

- **The result goes into the existing `readType=hostId` answer.** The reservations list and the details page both already read it. A separate endpoint would need new API Gateway routes and a second call for the same bookings.
- **It is behind its own setting, `GUEST_SCREENING_VISIBLE`.** While the Truvi schedule is off, every paid upcoming booking has no result and would show as pending. It is not the same setting as `TRUVI_SCREENING_ENABLED`, because pausing the runs should not hide the results that are already there.
- **A failed read does not break the page.** The host still gets the reservations, without the field, and the Lambda logs `GUEST_SCREENING_READ_FAILED`.
- **A technical failure has its own status.** Ilan asked for this: `UNAVAILABLE` and `NOT_SCREENED` say nothing about the guest, `FAILED` does.
- **`RETRY` after the arrival is `UNAVAILABLE`.** The screening run only takes bookings with an arrival in the future, so nothing would ever change that row again.

```
no row / RETRY ──▶ paid? ──no──▶ nothing
                     │yes
                     ▼
              arrival in the future? ──yes──▶ PENDING
                     │no
                     ▼
              RETRY ──▶ UNAVAILABLE      no row ──▶ nothing

PASSED / FLAGGED / FAILED ──▶ the same       ERROR ──▶ UNAVAILABLE
CANCELLED / CANCEL_REFUSED ──▶ nothing       SKIPPED ──▶ NOT_SCREENED
```

## Failure modes

| Code path | Realistic failure | Test | Handling | Visible to the user |
|---|---|---|---|---|
| Reading the results | The table is missing or the query fails | yes | logged, the reservations are returned without the field | the label is missing, the page works |
| Reading the results | The host has no properties | yes | no query | no |
| Status for the host | A saved status Domits does not know | yes | nothing is shown | the label is missing |
| The schedule is turned off | New bookings stay `PENDING` | no (manual) | the runbook says to turn `GUEST_SCREENING_VISIBLE` off too | yes, the label stays on pending |

## What already exists

- `guest_risk_assessment` and its entity, filled by the Truvi runs. Nothing in there changes.
- `readByHostId` already limits the answer to the properties of the logged in host, so this needs no new access check.

## Not in scope

- The labels in the reservations list and on the details page: the next pull request.
- An email and an in-app notification for a flagged or failed guest.
- The "Insurance & Risk Mitigation" tab under the account settings (#1499).
- Turning it on: first the host screens and an end-to-end test.
