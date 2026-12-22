# feat(host-calendar): set the minimum and maximum stay for a season of days from the calendar (#2299)

Pull request: #
Issue: #2299
Reviewed commit: e2cc80856
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (8/10) | `websiteQuoteService.js` | The stay rules per date reach the channels, but not a guest who books on Domits. The guest quote reads only the property-level minimum and maximum stay, and the booking check reads only `is_available` from `property_calendar_override`. A season of 7 nights minimum is sent to Airbnb and Booking.com, and a Domits guest can still book 2 nights in it. | Accepted for this change, and written in the pull request. A rule per date is already saved and synced today when a host sets it on one day, so this is not new. Making the Domits quote read it is a backend change and a separate pull request. |
| P3 (8/10) | `useCalendarSelection.js:871` | The season is not stored. `handleSetSeasonStay` writes `minStay` and `maxStay` on every day between the two dates, for at most a year. Days after the end date keep their rule, and the season has no name. | Accepted, like the recurring blocks and the seasonal price. A stored season rule is a separate decision. |
| P3 (7/10) | `useCalendarSelection.js:871` | A field left empty keeps the value the day already has. A host who wants to remove a minimum stay for a season cannot do it with this card. | Accepted. The card says an empty field is not changed, and the host can still change one day from the calendar. A clear button is a second change. |
| P3 (7/10) | `useCalendarSelection.js:871` | Days that are booked or blocked in the season get the rule as well. The rule has no effect on a stay that is already booked. | Accepted. A rule on a booked day does not hurt, and skipping those days would give the host a count that is hard to explain. |
| P3 (5/10) | `components/Sidebar/SeasonStayCard.jsx` | The first day is checked against the UTC date, like the rest of the calendar. For a host east of UTC, in the first hour after midnight, today is still the day before. | Accepted, because the month view and the highlighted day use the UTC date too. Changing it is a decision for the whole calendar. |
| P3 (7/10) | `HostCalendar.jsx` | The card and the hook are tested on their own. The wiring in `HostCalendar` has no test, because there is no test file for `HostCalendar`. | Accepted. The wiring is one prop and one card in the availability settings. A `HostCalendar` test file is bigger than this change. |

## Not in scope

- The Domits guest quote and booking check reading the stay rules and the price per date. That is a backend change and needs its own issue.
- A name for the season, and a season that comes back every year.
- A stored season rule that also covers days after the end date.
- Removing a minimum or maximum stay for a season.
- Advance notice and cancellation rules per season. They are separate items in #2299.
