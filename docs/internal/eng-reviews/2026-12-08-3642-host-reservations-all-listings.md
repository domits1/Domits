# #3642 fix(reservations): show the reservations of all the host's listings, not only 12

Pull request: #4202
Issue: #3642
Reviewed commits: 25489364d and 48204584a, each before it was made
Result: no blocking findings

```
GET /bookings?readType=hostId            host id from the verified token
  ▼
LambdaRepository.getPropertiesFromHostId
  property WHERE hostid = host           every status, no limit
  property_pricing, property_location, property_rule WHERE property_id IN (...)
  ▼
ReservationRepository.readByHostId
  booking (+ its rules) WHERE property_id IN (...)     one query
  grouped per listing ─▶ [{ id, title, rate, city, country, rules, res: { response } }]
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P4 (6/10) | lambdaRepository.test.js | The test for an inactive listing checks that the listing query has no status filter; a mocked query builder cannot run the filter itself. | Accepted: it is the strongest check a mocked database allows, and the query is two lines long. |

## Not in scope

- The public `property/bookingEngine/byHostId` endpoint keeps `ACTIVE` and `LIMIT 12`: the booking engine uses it. The calendar fallback and the iCal sync form still read it and see at most 12 listings; that needs its own change.
- `readByHostIdSingleProperty` (the calendar) still reads per listing.
- Co-hosts see the reservations of listings whose `hostid` is their own, as before.
