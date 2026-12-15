# fix(search): pin the calendar test date so it passes outside November

Pull request: #<number>
Issue: none
Reviewed commit: 6b9b591ee
Result: no blocking findings

## Findings

No findings.

The checks the review made:

- `react-scripts` 5.0.1 runs Jest 27.5.1, where `jest.useFakeTimers('modern')` and `jest.setSystemTime` exist. The old `jest.useFakeTimers({ now })` form is ignored there, which is why the test used the real date.
- The other two tests in `SearchBar.calendar.test.jsx` do not depend on the date.
- `jest.useRealTimers()` in the `afterEach` still restores the real clock.

## Not in scope

- `frontend/web/src/features/review/tests/DecliningPropertyRatings.test.js:127` calls `jest.useFakeTimers({ shouldClearNativeTimers: true })`. Jest 27 ignores that option too, but the test does not set a date, so it is not affected.
- A lint rule against the `{ now }` form of `useFakeTimers`.
