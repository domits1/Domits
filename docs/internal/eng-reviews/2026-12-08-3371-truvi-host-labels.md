# feat: show the Truvi result to the host #3371

Pull request: #<number>
Issue: #3371
Reviewed commit: the staged diff on 6a3a3d5cd
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (9/10) | HostReservationDetails.js:966 `if (initialBooking) {` | Coming from the list, the details page uses the booking the list passed along. After a refresh it can still show the old result. | Accepted: the whole page already works like this, also for the booking status. Opening it again from the list shows the new result. |
| P3 (7/10) | GuestScreeningCard.js `<dd>{screening.reason}</dd>` | The reason is the text Truvi gives about a guest. | Accepted: Ilan and Stefan want the host to see it. It is only on the details page, not in the list, and React shows it as plain text. The privacy policy has to be checked before this is turned on. |
| P3 (6/10) | guestScreeningContent.js `if (!Object.hasOwn(t.statuses, String(status))) {` | A status the web app does not know shows nothing, without an error. | Accepted: showing nothing is better than a wrong label about a guest. |

## Why the code is like this

- **Nothing shows without `guestScreening`.** The API only sends that field when `GUEST_SCREENING_VISIBLE` is on, so this can be merged before Truvi goes live.
- **A technical failure is grey, not red.** Pending, unavailable and not screened say nothing about the guest. Only `FAILED` is red.
- **The next step is only there for flagged and failed.** Those are the only results where the host has to do something.
- **No extra "Message guest" button.** The guest card right above it already has one.
- **No cancel button.** Ilan and Stefan want no automatic cancellation, and cancelling by hand is not decided yet. The text says the booking is not cancelled automatically.
- **The texts are in all four languages, the rest of these pages is English.** New text goes in the content files. Translating the pages is separate work.

## Failure modes

| Code path | Realistic failure | Test | Handling | Visible to the user |
|---|---|---|---|---|
| Label and card | The field is missing or `null` | yes | nothing is shown | no, the page looks like before |
| Label and card | A status the web app does not know | yes | nothing is shown | the label is missing |
| Texts | A language without these texts | yes | English is used | yes, in English |

## What already exists

- The `guestScreening` field in the `readType=hostId` answer (#4200). Both pages already read that answer.
- The card style of the details page is reused, so the new card looks like the others.

## Not in scope

- An email and an in-app notification for a flagged or failed guest: the next pull request.
- The "Insurance & Risk Mitigation" tab under the account settings (#1499).
- Turning it on: first an end-to-end test.
