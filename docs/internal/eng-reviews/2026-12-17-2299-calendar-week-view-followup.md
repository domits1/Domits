# fix(host-calendar): follow-up to the Week view, clear a hidden selection and name both years (#2299)

Pull request: #4326
Issue: #2299
Reviewed commit: 161d041a4
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (8/10) | `useCalendarSelection.js:506` | The selection is cleared as a whole when one selected day is no longer shown. A selection of several days is lost even if some of them are still in the new week. | Accepted. Keeping only the shown days would leave a selection the host did not make, and its price and restrictions form would describe other days. The host selects again, which is one click. `useCalendarSelection.shownDays.test.js` checks that a hidden selection is cleared and a shown one stays. |
| P3 (6/10) | `useCalendarSelection.js:506` | The clearing is an effect, so for one render after the arrow is clicked the sidebar still shows the old selection. | Accepted. The state is cleared right after that render, before the host can act on it. |
| P3 (6/10) | `HostCalendar.jsx:724` | In the week view the hook gets a new `monthGrid` array on every render, so the effect runs on every render. | Accepted. The effect only sets state when a selected day is hidden, and then the selection is empty, so it cannot loop. |

## Not in scope

- A test of the arrows through `HostCalendar` itself. `shiftCursor` is now in `utils/date.js` and tested there, which covers the Dec 28 to Jan 4 move. A test file for `HostCalendar` is a bigger change.
- `Today` in the week view still uses the UTC date, like the month view and the highlighted day. That is a decision for the whole calendar.
- The mobile and tablet check of the week row, which the reviewer asked for. That is a manual check on a small screen, not a code change.
