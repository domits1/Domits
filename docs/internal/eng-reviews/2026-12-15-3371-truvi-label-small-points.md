# fix: Karim's last small points on the Truvi host labels #3371

Pull request: to be opened
Issue: #3371
Reviewed commit: 619301c34
Result: no blocking findings

Karim approved #4232 with three small points. Each was reviewed against its own staged diff before its commit. After the browser check, the whole branch was reviewed again. That second review found two more points, both fixed on this branch.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (9/10) | HostReservationDetails.js:1306-1307 `<span>{viewModel.nightCountText}</span>` | Seen in the browser: while the booking loads, the property card showed "0 nights" and "0 guests". It is the same kind of fake zero as the 0.00 total. It was already there before this branch. | Fixed: both texts show "Loading..." while the page loads, with a test. |
| P3 (6/10) | HostReservationDetails.js:1403 (before the fix) | An existing comment in the moved amount block showed up as a new line in the diff. The team does not want new comments in code. | Fixed: the comment is removed. What it said is kept below, under "Why the amount rows are hidden for OTA bookings". |
| P3 (6/10) | guestScreeningContent.test.js | The not screened text is now pinned word for word in four languages, so a text change also needs a test change. | Accepted: this is what Karim asked for. A wrong cause in a guest text is not visible any other way. |
| P3 (5/10) | HostReservationDetails.guestScreening.test.js | The failed request test sets `getAccessToken` to return a token. | Accepted: CRA resets mocks between tests, and the other tests in the file pass after it. |

## What changed

1. **A failed request with a host session shows the error.** A new test opens the page from the list with a session and a request that fails, and expects "Failed to load reservation details." and no guest screening card. It locks in the choice from #4232: an error the host can see, not an old screening result. With a temporary fallback to the list booking the test goes red.
2. **The not screened text is pinned in nl, de and es too.** The test now checks the exact text in all four languages instead of only "starts with Truvi". With the old Dutch cause put back, the test goes red.
3. **No 0.00 total while the booking loads.** The payment card gets the shell loading state. While it loads, `PaymentAmounts` shows "Loading amount..." instead of the nightly price, the cleaning fee and the total, which were all 0.00. The loader is the same `InlineLoader` the other cards use.
4. **No "0 nights" and "0 guests" while the booking loads.** The night and guest count show "Loading..." until the booking is there. The third place that uses the night count, the price row in the payment card, is hidden while loading, so "x Loading..." never shows.

## Why the amount rows are hidden for OTA bookings

This was a comment in the code, removed in this branch. An OTA booking only sends its total. The Domits nightly price and cleaning fee would not add up to it, so for those bookings (`channelTotal` is set) the payment card only shows the total.

## Failure modes

| Code path | Realistic failure | Test | Handling | Visible to the user |
|---|---|---|---|---|
| Payment card with a session | The request never answers | yes, the loader test | the loader stays, no 0.00 | yes, "Loading amount..." |
| Property card with a session | The request never answers | yes, the count test | "Loading..." instead of 0 | yes |
| Details page with a session | The request fails | yes, the new test | the error state | yes, "Failed to load reservation details." |
| Details page | The booking arrives | yes, the other card tests | the amounts and counts replace the loaders | yes |

## What already exists

- `isShellLoading` already told the other cards that the page is still loading. The payment card and the counts now use it too.
- `InlineLoader` and `t.labels.loadingValue` are reused, not new loaders or texts.
- "Download receipt" and "View in calendar" were already disabled while loading (`disabled={!hasReservationData ...}`).

## Not in scope

- Translating the details page. Its texts are English only today; the other languages fall back to English, so "Loading amount..." follows that.
- The browser console shows a PropTypes warning that `t.labels.none` is required but missing (HostReservationDetails.js:888 `none: PropTypes.string.isRequired`). It is the same on acceptance and only a development warning, so it is left for a separate fix.

## Tests

- Each change was checked against its failure: the loader test and the count test failed before their fix, and the two test changes go red when the old behaviour is put back.
- Web suite: 411 suites. The only failures are the known `HostPayments.test.js` and `panoramaElitePagesPin.test.jsx` on this Windows machine.
- Browser: checked locally as a logged-in host at a width of about 800px, with the requests held back in the browser. While loading, the payment card shows "Loading amount..." and the property card shows "Loading..." for the counts, with no 0 anywhere. After loading, the card shows the price, the cleaning fee and the total as before. The PR has three screenshots of this. Not checked on a phone or a wide desktop screen.
- Backend suite: no backend file changed. Only the 7 suites that also fail on acceptance locally.
