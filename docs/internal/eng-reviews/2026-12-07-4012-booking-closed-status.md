# feat(bookings): Closed status for a checked-out stay (#4012)

Pull request: #4198
Issue: #4012
Reviewed commit: cbb2181a1
Result: no blocking findings in the eng-review; 1 blocking in the PR review, fixed

## Findings

The eng-review found nothing. Closed is derived, not stored: a booking is closed when its status is Paid and `checked_out_at` is set (`bookingService.js` `markCheckedOut` sets it). Revenue, reviews and messaging keep reading `Paid`, so nothing downstream changes. The closed check runs after the ownership check in `modifyBookingDates`, `updateSpecialRequest` and `cancelBooking`, so a stranger still gets Forbidden, not the closed message.

The PR review found these:

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 | bookingService.js `markCheckedOut` | A host could check out a booking before the guest arrived, with no undo, and the guest could then no longer cancel | Fixed: check out is refused before the arrival date; the host details page shows the check-out action only from the arrival date |
| P3 | guestdashboard/ReservationDetails.jsx | The guest still saw Cancel on a closed stay and got "Could not cancel this booking. Please try again." | Fixed: the cancel card is hidden on a closed stay |
| P3 | this record | Pull request number missing | Fixed |

## Not in scope

- Closed stays still sit under the Upcoming tab of the host reservations list.
- A paid stay whose departure date has passed but that the host never checked out does not close on its own.
- The guest special request box stays visible on a closed stay; saving it shows the existing error.
