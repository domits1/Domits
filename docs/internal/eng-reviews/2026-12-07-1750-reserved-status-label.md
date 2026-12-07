# feat(reservations): show Reserved for bookings awaiting payment on host screens (#1750)

Pull request: #<number>
Issue: #1750
Reviewed commit: f59079f02
Result: no blocking findings

## Findings

No findings.

The labels are display only: `labelMap[booking.status]` is read at `HostReservations.js:636` and `RECEIPT_STATUS_LABELS` at `HostReservationDetails.js:786`. No filter, export or status check reads the label text.

## Not in scope

- The payment-status label stays "Awaiting payment" (`HostReservationDetails.js:76` and the payment box), because it describes the payment, not the reservation.
- Guest screens, which already say "Accepted — payment required".
- The mobile app (`frontend/app`).
- The time limit for Reserved and the Expired status (#4011), and the Closed status (#4012).
