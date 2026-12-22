# feat(host-calendar): set a price for a season of days from the calendar (#2299)

Pull request: #4336
Issue: #2299
Reviewed commit: 0475ed4aa
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (8/10) | `useCalendarSelection.js:856` | The season is not stored. `handleSetSeasonPrice` writes `nextPropertyPriceOverrides[key] = value` for each day between the two dates, so the price is a set of single-day prices, for at most a year. Days after the end date keep their price, and the season has no name. | Accepted, like the recurring blocks. The calendar and the channel sync already read a price per date, so no table and no reader changes. A stored season rule is a separate decision. |
| P3 (7/10) | `useCalendarSelection.js:842` | A price the host already set on a day in the season is replaced, without a warning. The card tells the host how many days it changed, but not which ones had another price. The same goes for a weekend day, which gets the season price instead of the weekend rate. | Accepted. The card says "one nightly price for every day" and "you can change a day again from the calendar". A warning that lists the replaced prices would be a second change. |
| P3 (5/10) | `components/Sidebar/SeasonPriceCard.jsx:21` | The first day is checked against the UTC date, like the rest of the calendar. For a host east of UTC, in the first hour after midnight, today is still the day before. | Accepted, because the month view and the highlighted day use the UTC date too. Changing it is a decision for the whole calendar. |
| P3 (7/10) | `HostCalendar.jsx` | The card and the hook are tested on their own. The wiring in `HostCalendar` has no test, because there is no test file for `HostCalendar`. | Accepted. The wiring is one prop and one card in the pricing settings. A `HostCalendar` test file is bigger than this change. |

## Not in scope

- A name for the season, and a season that comes back every year.
- A stored season rule that also covers days after the end date. That needs its own table and every reader of the price to expand it.
- A price for some weekdays only. The recurring blocks card does that for availability.
- Minimum stay or discounts per season. They are separate items in #2299.
- A backend change. The price per date is already saved through the same overrides.
- The Domits guest price. The guest quote reads no price per date today (`websiteQuoteService.js` only reads the property-level stay restrictions), so a season price reaches the channels but not a guest who books on Domits. This is the same for a price set on a single day, so it is not new, and it needs its own change in the quote.
