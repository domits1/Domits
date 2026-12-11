# fix(guest-bookings): show an empty state when there are no bookings, and a toast with a retry on a real error (#122)

Pull request: #4242
Issue: #122
Reviewed commit: 83fc4f975
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (7/10) | GuestBooking.js:201 | Every 404 from the bookings call is read as "no bookings". The backend answers 404 "No booking found." for a guest without bookings (`readByGuestId` in `reservationRepository.js`), but a wrong API URL would also answer 404 and then look like an empty list. | Accepted, because the 404 is how the backend says "none" today, and the call goes to one fixed endpoint. Any other status still shows the error. |
| P3 (6/10) | GuestBooking.js:178 | The empty message "You do not have any bookings yet." shows for a moment before the loader on every visit: `loadUser` ends loading before `fetchBookings` starts it again. It was there before this change. | Accepted, not part of this issue. The 404 test waits for the load to finish because of it. |
| P3 (6/10) | GuestBooking.js:205 | A real failure shows a toast and the inline message at the same time. | Accepted, because the toast disappears and the inline message keeps the Try again button on the page. |

## Not in scope

- "Align the design with the general theme": only the error and empty-state styling was touched (the Try again button in `GuestBooking.scss`). Restyling the whole page needs a reference page from the issue.
- The backend still answers 404 for a guest without bookings. Returning an empty list would change the other callers (`useGuestDashboardData.js`, `ReservationDetails.jsx`), so the frontend reads the 404 instead.
- `useGuestDashboardData.js` and `ReservationDetails.jsx` also call `getGuestBookings`; they now get `error.status` on a failure but behave as before.
- `bookingAPI.js` and `GuestBooking.scss` were already not formatted by Prettier before this change, so they were not reformatted.
