# fix: Karim's points on the Truvi host labels #3371

Pull request: to be opened
Issue: #3371
Reviewed commit: 1a6a8f29a
Result: no blocking findings

These are the four small points Karim left when he approved #4209. Each was reviewed against its own staged diff before its commit.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (8/10) | HostReservationDetails.js:973 `if (!authToken && initialBooking) {` | With a host session the details page now always loads the bookings again, also when it was opened from the list. That is one more request, and it reads all bookings of the host. | Accepted: a reload already made this request, and an old Truvi result can tell the host "You do not have to do anything" for a guest that failed. |
| P3 (7/10) | HostReservationDetails.js:973 | If that request fails while the host is logged in, the page shows its error state instead of the booking from the list. | Accepted on purpose: an error the host can see is safer than an old screening result. The booking from the list is still used when there is no session. |
| P3 (5/10) | GuestScreening.module.scss:54 `clamp(1.125rem, 1rem + 0.6vw, 1.4375rem)` | On a phone the card title is now a bit smaller than the other card titles, which stay at a fixed 23px. | Accepted: from about 1170px wide it is 23px, the same as the other cards. Moving the whole page to rem is a separate change. |
| P3 (4/10) | HostReservations.js:56 `if (Array.isArray(data?.response)) {` | The list test now uses the real body (the array), so it no longer goes through the `response` branch. | Accepted: the branch stays for callers that still pass the wrapped shape. |

## What changed

1. **The list test uses the real API shape.** The Lambda returns `JSON.stringify(result.response)`, so the body is the array of properties, not `{ response: [...] }`.
2. **The details page loads the booking fresh.** The booking from the list is now only used when there is no host session. A new test opens the page with a pending result from the list and a failed result from the API, and expects "Screening failed".
3. **"Not screened" names no cause.** The backend saves `SKIPPED` when the property has no location, the host has no email, Truvi refuses the input, or the guest was imported from Channex or SiteMinder. The old text blamed missing guest details. The new text is "Truvi could not check this booking. This says nothing about the guest." in all four languages. The label stays "Not screened".
4. **No fixed px font sizes.** The title uses clamp, and the text and reason use 0.875rem.

## Failure modes

| Code path | Realistic failure | Test | Handling | Visible to the user |
|---|---|---|---|---|
| Details page with a session | The bookings API times out or fails | no own test; the existing catch | `setError(true)` | yes, the page shows its error state |
| Details page with a session | The booking is no longer in the host's list | no own test | throws "Reservation not found." | yes, the error state |
| Details page with a session | The result changed after the list was opened | yes, HostReservationDetails.guestScreening.test.js | the fresh booking is used | yes, the new result |
| Details page without a session | Opened from the list | yes, the other card tests | the booking from the list is used | yes |

## What already exists

- `findReservationBooking` already had the fresh path (`getReservationsFromToken` and `mapReservations`) for a direct link. It is reused, not rebuilt.
- `resolveGuestScreening` and the four content files already held the texts. Only one text changed.

## Not in scope

- The single-property read (`readType=hostId` with `property_Id`) still has no `guestScreening`. Nishchal and Karim raised this on #4200. It is only used by the calendar (`readByHostIdSingleProperty`), its answer has another shape (`{ query, pricing }`), and the calendar shows no screening. It gets the field when a screen needs it.
- Showing the host why a booking was skipped. The reason is only kept in `error` and can contain data, so that is a product question for Stefan and Ilan.
- Showing the list booking first and replacing it when the fresh one arrives. That is more code for a small speed win.
- Moving the rest of the details page from px to rem.

## Tests

- Each new test failed first: the fresh-load test failed on `getReservationsFromToken` not being called, and the five text tests failed on the old texts.
- Web suite: 391 suites. The only failures are the known `HostPayments.test.js` and website tests that fail on the euro sign and 5 s timeouts on this Windows machine. None of them touch the reservation pages.
- Backend suite: no backend file changed. One run showed `taskService.getUploadUrl.signing.test.js` failing; it passes when run alone.
