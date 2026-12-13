# #3642 fix(reservations): show the reservations of all the host's listings, not only 12

Pull request: #4202
Issue: #3642
Reviewed commits: 25489364d and 48204584a, and after the review of 8 December cacd2a4be and b6ba3e4e1, each before it was made
Result: no blocking findings

```
GET /bookings?readType=hostId            host id from the verified token
  ▼
LambdaRepository.getPropertiesFromHostId
  property WHERE hostid = host           every status, no limit
  property_pricing, property_location, property_rule WHERE property_id IN (...)
  ▼
ReservationRepository.readByHostId
  booking (+ its rules) WHERE property_id IN (...) AND hostid = host     one query
  grouped per listing ─▶ [{ id, title, rate, city, country, rules, res: { response } }]
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P4 (6/10) | lambdaRepository.test.js | The test for an inactive listing checks that the listing query has no status filter; a mocked query builder cannot run the filter itself. | Accepted: it is the strongest check a mocked database allows, and the query is two lines long. |
| P2 (7/10) | reservationRepository.js | Review of 8 December: the booking query filtered only on the listing, so a listing that changed hands would show the earlier host's bookings with guest details. | Fixed in cacd2a4be: the query also filters on `booking.hostid`, as `readByHostIdSingleProperty` already did. Marketplace, website and Channex bookings all store the listing's host there. |
| P3 (6/10) | both test files | Review of 8 December: the tests only covered reads that succeed. | Fixed in b6ba3e4e1: a failing pricing read and a failing booking read make the whole read fail, never a partial list. |
| P3 (6/10) | lambdaRepository.js | Review of 8 December: a listing without a pricing row has `rate: null`, and the page then shows 0 as its total and commission. | Accepted: every listing gets a pricing row when it is created, and before this change such a listing made the whole page fail. |
| P3 (6/10) | reservationRepository.js | Second review: with the host filter, the calendar of a listing that changed hands no longer marks the earlier host's future bookings as booked. | Accepted: the booking conflict check still blocks those dates, so nothing can be double booked; showing occupied dates without guest data is a separate change. |
| P4 (5/10) | reservationRepository.readByHostId.test.js | Second review: the host filter test checks the predicate, not a booking of another host being left out. | Accepted: a mocked query builder does not run the filter, so the predicate is what can be checked. |

## Not in scope

- The public `property/bookingEngine/byHostId` endpoint keeps `ACTIVE` and `LIMIT 12`: the booking engine uses it. The calendar fallback and the iCal sync form still read it and see at most 12 listings; that needs its own change.
- The host calendar reads its booked dates through `readByHostId` (`useCalendarBookings`), so it now sees every listing too. `readByHostIdSingleProperty` (one listing at a time) is unchanged: a pricing read, then one booking query.
- The page shows "No reservations yet" after a failed load once the error toast is gone; that is older page behaviour, outside this backend change.
- Co-hosts see the reservations of listings whose `hostid` is their own, as before.
