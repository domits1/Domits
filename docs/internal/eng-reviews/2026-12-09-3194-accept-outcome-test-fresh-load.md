# #3194 Accept outcome test loads the booking fresh

Branch: `3194-accept-outcome-test`, base `acceptance`. Issue: #3194. Reviewed commit: 045022c21, before it was made. Result: no blocking findings.

The web tests on `acceptance` were red after #4203 and #4232 both merged. #4232 made the reservation page load the booking fresh when there is a host session: `findReservationBooking` in `HostReservationDetails.js` only returns the booking from the list when there is no token. `HostReservationDetails.acceptOutcome.test.js` from #4203 has a token and mocked `getReservationsFromToken` as `{}`, so both its tests showed "Failed to load reservation details." and never reached the Accept button.

The test now mocks `getReservationsFromToken` with the real body of the host bookings API, a list of properties with their bookings under `res.response`, holding the request. That is the shape `getPropertiesArray` and `getReservationsArray` read and the one `HostReservationDetails.guestScreening.test.js` uses. The page finds the request through its real fresh load, and `isOverlappingInquiry` skips the request itself, so the confirmation is unchanged. The assertions on the payment link warning and on the server's refusal reason did not change, so the tests still fail when the accept outcome breaks.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| Minor (second review) | HostReservationDetails.acceptOutcome.test.js:46 | The router still passes the same request as `state.booking`; without it, the test would show more clearly that the Accept button depends on the fetched booking | Not taken over: the reservations list opens this page with that state, so the test keeps the real navigation; `HostReservationDetails.guestScreening.test.js` already covers that the fresh booking wins over the list one |

## Not in scope

- The page itself: loading the booking fresh is the intended change of #4232.
- A shared test fixture for the host bookings body: two tests use it, each with its own booking.
