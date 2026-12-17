# feat(host-calendar): add a Week view next to Month and Year (#2299)

Pull request: #4314
Issue: #2299
Reviewed commit: 320d5b929
Result: 1 blocking, fixed

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (9/10) | `CalendarGrid.jsx:247`, `useCalendarSelection.js:744` | A week over a month end showed the days of the other month dimmed and not selectable. The week arrows move 7 days, so the cursor stays in the first month: on Dec 28 - Jan 3 the days Jan 1 to 3 could not be clicked, while one click later they were. `isSameMonthUTC(date, monthCursor)` dimmed them, and `if (!currentMonthKeys.has(key)) { return; }` refused them. Prices and blocks of the other month were already loaded, because the overrides request loads all dates of the property. | Fixed in ec5dfc456, de07ed3f4 and 320d5b929. In the week view no day is shown as outside the month, and the selection covers the seven days of the shown week (`selectWholeGrid`, off by default). Month and Year are unchanged. Tests check the hook with and without the option, a week over a month end, and that Month still dims the days of the other months. |
| P3 (8/10) | `HostCalendar.jsx:609`, `HostCalendar.jsx:778`, `HostCalendar.jsx:780` | `shiftCursor`, `today` and `changeView` live in the component and have no test of their own. The date logic they use (`addDaysUTC`, `resolveWeekFocus`, `getWeekRow`) is tested, and the arrows are tested at the grid, but not the arrows moving the cursor in `HostCalendar`. | Accepted for this PR. There is no test file for `HostCalendar` yet, and adding one is bigger than this change. Follow-up: move `shiftCursor` into `utils/date.js` and test it there. |
| P3 (5/10) | `HostCalendar.jsx:778` | `Today` in the week view uses the UTC date (`startOfDayUTC(new Date())`). For a host east of UTC, in the first hour after midnight local time, it shows the week of the day before. | Accepted, because the month view and the highlighted day already use the UTC date (`getUtcTodayParts`). The week view follows them, so the three agree. Changing it is a decision for the whole calendar. |
| P3 (5/10) | `utils/date.js:63` | The week title shows only the year of the last day. For Dec 28 - Jan 3 it reads "Dec 28 - Jan 3, 2027". | Accepted. The title is correct and short, and the year of the first day follows from the month. |

## Not in scope

- The daily view. It is a separate item of the "daily, weekly, and monthly calendar view" use case in #2299.
- Unit and recurring-block features from the same list. They need other changes.
- The failing suites in `src/features/hostdashboard/website/tests`. They do not use the calendar. One of them also fails without this change.
