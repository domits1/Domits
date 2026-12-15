# fix: Karim's last small points on the Truvi host labels #3371

Pull request: to be opened
Issue: #3371
Reviewed commit: 4eeb72449
Result: no blocking findings

Karim approved #4232 with three small points. Each was reviewed against its own staged diff before its commit.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (6/10) | guestScreeningContent.test.js | The not screened text is now pinned word for word in four languages, so a text change also needs a test change. | Accepted: this is what Karim asked for. A wrong cause in a guest text is not visible any other way. |
| P3 (5/10) | HostReservationDetails.guestScreening.test.js | The failed request test sets `getAccessToken` to return a token. | Accepted: CRA resets mocks between tests, and the other tests in the file pass after it. |

## What changed

1. **A failed request with a host session shows the error.** A new test opens the page from the list with a session and a request that fails, and expects "Failed to load reservation details." and no guest screening card. It locks in the choice from #4232: an error the host can see, not an old screening result. With a temporary fallback to the list booking the test goes red.
2. **The not screened text is pinned in nl, de and es too.** The test now checks the exact text in all four languages instead of only "starts with Truvi". With the old Dutch cause put back, the test goes red.
3. **No 0.00 total while the booking loads.** The payment card gets the shell loading state. While it loads, `PaymentAmounts` shows "Loading amount..." instead of the nightly price, the cleaning fee and the total, which were all 0.00. The loader is the same `InlineLoader` the other cards use.

## Failure modes

| Code path | Realistic failure | Test | Handling | Visible to the user |
|---|---|---|---|---|
| Details page with a session | The request never answers | yes, the loader test | the loader stays, no 0.00 | yes, "Loading amount..." |
| Details page with a session | The request fails | yes, the new test | the error state | yes, "Failed to load reservation details." |
| Details page | The booking arrives | yes, the other card tests | the amounts replace the loader | yes |

## What already exists

- `isShellLoading` already told the other cards that the page is still loading. The payment card now uses it too.
- `InlineLoader` is reused, not a new loader.

## Not in scope

- Translating the details page. Its texts are English only today; the other languages fall back to English, so "Loading amount..." follows that.
- The browser console shows a PropTypes warning that `t.labels.none` is required but missing (HostReservationDetails.js:888 `none: PropTypes.string.isRequired`). It is the same on acceptance and only a development warning, so it is left for a separate fix.

## Tests

- Each change was checked against its failure: the new loader test failed before the fix, and the two test changes go red when the old behaviour is put back.
- Web suite: 411 suites. The only failures are the known `HostPayments.test.js` and `panoramaElitePagesPin.test.jsx` on this Windows machine.
- Browser: checked locally as a logged-in host at a width of about 800px. With the requests held back in the browser, the payment card shows "Loading amount..." and no 0.00. After loading it shows the price, the cleaning fee and the total as before. Not checked on a phone or a wide desktop screen.
- Backend suite: no backend file changed. Only the 7 suites that also fail on acceptance locally.
