# fix: keep imported bookings from blocking the Truvi run #3371

Pull request: #<number>
Issue: #3371
Reviewed commits: bb049659d and 70f099fc4, each reviewed as a staged diff before it was made
Result: no blocking findings

A booking from Airbnb or Booking.com comes in through Channex or SiteMinder with status `Paid`, without a guest email or phone and without a Domits account. The Truvi run still asked `GetUserInfo` for that guest. When the lookup throws, nothing is saved, so the booking has no row, sorts first and comes back every run. A run handles 10 bookings, so ten of these stop the screening of every other booking.

```
booking to screen
  │
  ├─ has an email ───────────────────────────────▶ Truvi
  ├─ imported (guest id has a colon) ────────────▶ SKIPPED, no lookup
  └─ Domits account ─▶ GetUserInfo
                         ├─ answer ──────────────▶ Truvi
                         └─ cannot be read ──────▶ RETRY, behind the others, the run fails visibly
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (8/10) | truviBookingScreener.js, `#buildInput` | The finding this pull request fixes: a lookup that throws leaves the booking first in line every run. `GetUserInfo` is not in this repository, so it is not known whether it throws for an imported guest or answers with an empty list. | Fixed for both: imported guests are not looked up, and any failed lookup moves behind the others. |
| P2 (8/10) | truviBookingScreener.js, `#moveToBack` | Saving a `RETRY` row over a row that already has a `providerAssessmentId` would lose the id the cancel run needs. | Fixed before the commit: an existing row only gets a new `updatedat`. Tested. |
| P3 (8/10) | userContactRepository.js, `#fetchUser` | A JSON parse error can repeat the text it could not read, guest details included, and the run writes its errors to CloudWatch. | Fixed: the message only holds the name of the error. Tested. |
| P3 (7/10) | userContactRepository.js:5 `IMPORTED_GUEST_SEPARATOR` | The test builds the guest id itself, so it does not notice when the import uses another separator. | Accepted: the failed lookup then moves behind the others, so it still blocks nothing. |
| P3 (8/10) | truviBookingScreener.js, `#moveToBack` | An account that can never be read again gives an error in every run that lists it, until the arrival date. | Accepted: it is visible and no longer holds up other bookings. |

## Failure modes

| Code path | Realistic failure | Test | Handling | Visible |
|---|---|---|---|---|
| imported booking | no contact details | yes, truviImportedBooking.test.js for both channels | `SKIPPED`, no Truvi call | yes, the host sees "Not screened" |
| contact lookup | `GetUserInfo` is down or a permission is missing | yes, truviBookingScreener.test.js and userContactRepository.test.js | behind the others, never given up | yes, the run fails in CloudWatch |
| moving the booking | the database is down | yes | both errors are reported, the next booking goes on | yes, the run fails in CloudWatch |

## What already exists

- `SKIPPED` for a booking Domits cannot send, and the `RETRY` row with its place behind new bookings (#4123). Both are reused.
- `markAttempt` of the modify and cancel runs, which only sets `updatedat`.

## Not in scope

- Screening guests from other channels: Domits does not store their email or phone. Whether that should change is a product decision.
- Testing `GetUserInfo` with an imported guest id in AWS: part of the go-live test.
