# feat(host-calendar): block recurring weekdays from the calendar (#2299)

Pull request: #4312
Issue: #2299
Reviewed commit: 86a934c16
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (6/10) | `RecurringBlockCard.jsx` | "Blocked N days." shows when the save starts, not when it ends. If the save fails, `handleSaveFailure` shows the calendar save error (`activeErrorMessage` in `HostCalendar.jsx`, shown whatever the sidebar shows) and reloads the saved days, but the card keeps its old text until the host changes something. | Accepted. The failure is visible on the page and the calendar shows the real state. Waiting for the save would need the hook to return a promise, which the existing toggle does not do either. |
| P3 (6/10) | `RecurringBlockCard.jsx` | Today and the last day to choose use the UTC date (`toKey(new Date())`). For a host east of UTC, in the first hours after midnight local time, the block starts from the day before. | Accepted, because the calendar already uses the UTC date for today. Changing it is a decision for the whole calendar. |
| P3 (7/10) | `HostCalendar.jsx` | Showing the card under the availability settings is not covered by a test. There is no test file for `HostCalendar`. The helper, the hook function and the card are tested. | Accepted. A test for `HostCalendar` is bigger than this change. |

## Not in scope

- A stored rule such as "every Monday" that keeps blocking new weeks. That needs its own table and every reader of availability (guest booking, Channex sync, the quote service) to expand it. This change saves the single days through the existing date overrides, so every reader already respects them and no migration is needed. The cost: days after the chosen end date are not blocked, and opening a day again is done per day.
- Opening all days of a weekday in one step.
- Blocking further than a year ahead. One save is kept to at most 366 days.
