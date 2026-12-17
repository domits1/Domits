# feat(host-calendar): show the occupancy of the next six months (#2299)

Pull request: #4327
Issue: #2299
Reviewed commit: aabb27f6f
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (8/10) | `utils/occupancy.js:19`, `utils/occupancy.js:26` | The share is booked nights divided by all nights of the month. Nights the host blocked, or that another calendar blocked, stay in the total, so a month that is half blocked and fully booked in the open half reads 50%. | Accepted. The card says "nights booked" and not "occupancy rate of the open nights". Blocked days are held in several places (overrides, external calendars, availability ranges), and counting them here would be a second change. |
| P3 (5/10) | `components/Sidebar/OccupancyCard.jsx:7` | The first month is the month of `new Date()` in UTC, like the month view and the highlighted day. For a host east of UTC, in the first hour after midnight on the first of a month, the card still starts with the month before. | Accepted, because the rest of the calendar uses the UTC date, so they agree. Changing it is a decision for the whole calendar. |
| P3 (7/10) | `HostCalendar.jsx:961` | The card is tested on its own, and the count in `occupancy.test.js`. The wiring in `HostCalendar` that passes the booked days of the selected property has no test, because there is no test file for `HostCalendar`. | Accepted. The wiring is one prop. Adding a `HostCalendar` test file is bigger than this change. |

## Not in scope

- Revenue trends and a chart over a longer period. The use case asks for occupancy over time, and six months of booked nights is the first step.
- Past months. The card looks ahead from this month.
- Occupancy per unit. Bookings are not assigned to units yet, which is a separate item in #2299.
- A backend change. The booked days come from the reservations the calendar already loads.
