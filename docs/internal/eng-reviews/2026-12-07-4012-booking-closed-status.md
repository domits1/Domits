# feat(bookings): Closed status for a checked-out stay (#4012)

Pull request: #<number>
Issue: #4012
Reviewed commit: cbb2181a1
Result: no blocking findings

## Findings

No findings.

Closed is derived, not stored: a booking is closed when its status is Paid and `checked_out_at` is set (`bookingService.js` `markCheckedOut` sets it). Revenue, reviews and messaging keep reading `Paid`, so nothing downstream changes. The closed check runs after the ownership check in `modifyBookingDates`, `updateSpecialRequest` and `cancelBooking`, so a stranger still gets Forbidden, not the closed message.

## Not in scope

- Closed stays still sit under the Upcoming tab of the host reservations list.
- A paid stay whose departure date has passed but that the host never checked out does not close on its own.
- Guest screens still show change buttons; the backend refuses the change with "This stay is closed and can no longer be changed."
