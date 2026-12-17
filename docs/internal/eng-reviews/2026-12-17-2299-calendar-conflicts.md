# feat(host-calendar): show the nights booked on Domits and blocked by another calendar (#2299)

Pull request: #4328
Issue: #2299
Reviewed commit: 8297d8f6a
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (5/10) | `utils/conflicts.js:8` | A conflict is a night in the booked days of Domits that is also in the blocked dates of a connected calendar. If a channel shows a Domits booking back, the night would be listed as a conflict with itself. Not tried with a real Airbnb or Booking.com link. From the code: the Domits calendar link exports only the availability ranges, as "Available" events (`buildPropertyIcalExportEvents` in `HostCalendar.jsx`), and no bookings, so a Domits booking is not in the file a channel imports. The iCal import counts the nights from the start up to the end day, without the end day (`buildBlockedDatesFromEvents` in `Ical-retrieve/business/service/service.js`), and the booked days of Domits stop before the departure day, so a back-to-back stay has no shared night. `conflicts.test.js` checks both directions. | Accepted until it is tried with a real channel link. The card only lists nights and changes nothing. If hosts report false conflicts, the sync can mark the source of each blocked night, which is a separate change. |
| P3 (5/10) | `HostCalendar.jsx:839` | `todayKey` is the UTC date (`new Date().toISOString()`), like the rest of the calendar. For a host east of UTC, in the first hour after midnight, a conflict of the day before is still listed. | Accepted, because the month view and the highlighted day use the UTC date too. Changing it is a decision for the whole calendar. |
| P3 (7/10) | `HostCalendar.jsx:839` | The card and the count are tested on their own. The wiring in `HostCalendar` that passes the booked days and the external blocked dates has no test, because there is no test file for `HostCalendar`. | Accepted. The wiring is one `useMemo` and one prop. A `HostCalendar` test file is bigger than this change. |

## Not in scope

- Resolving a conflict, for example cancelling the booking or unblocking the night. Which one wins is a decision of the host, so the card tells the host to check with the guest or the other channel.
- Conflicts between two connected calendars. Only a booking on Domits against a connected calendar is checked.
- Marking the conflict days in the calendar grid.
- A backend change. Both lists are already loaded by the calendar.
