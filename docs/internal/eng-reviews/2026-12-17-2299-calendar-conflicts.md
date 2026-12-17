# feat(host-calendar): show the nights booked on Domits and blocked by another calendar (#2299)

Pull request: #4328
Issue: #2299
Reviewed commit: d305a7350
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (5/10) | `utils/conflicts.js:8` | A conflict is a night in the booked days of Domits that is also in the blocked dates of a connected calendar. If a connected calendar shows a Domits booking back, because the channel got it from the Domits calendar link, that night would be listed as a conflict although it is the same booking. I did not read the sync code, so this is unverified. | Accepted for now. The card only lists nights and tells the host to check them, it changes nothing. If hosts report false conflicts, the sync can mark the source of each blocked night, which is a separate change. |
| P3 (5/10) | `HostCalendar.jsx:839` | `todayKey` is the UTC date (`new Date().toISOString()`), like the rest of the calendar. For a host east of UTC, in the first hour after midnight, a conflict of the day before is still listed. | Accepted, because the month view and the highlighted day use the UTC date too. Changing it is a decision for the whole calendar. |
| P3 (7/10) | `HostCalendar.jsx:839` | The card and the count are tested on their own. The wiring in `HostCalendar` that passes the booked days and the external blocked dates has no test, because there is no test file for `HostCalendar`. | Accepted. The wiring is one `useMemo` and one prop. A `HostCalendar` test file is bigger than this change. |

## Not in scope

- Resolving a conflict, for example cancelling the booking or unblocking the night. Which one wins is a decision of the host, so the card tells the host to check with the guest or the other channel.
- Conflicts between two connected calendars. Only a booking on Domits against a connected calendar is checked.
- Marking the conflict days in the calendar grid.
- A backend change. Both lists are already loaded by the calendar.
