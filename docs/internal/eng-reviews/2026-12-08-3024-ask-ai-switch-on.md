# feat(footer): switch on the Ask AI buttons and show the toast below the header (#3024)

Pull request: #4219
Issue: #3024
Reviewed commit: 00f089ae3
Result: no blocking findings (non-blocking: on phones the shared Toast adds its own top offset, so the toast sits lower but visible)

## Before merge

- Stefan's go-live OK is required. This is the only pull request that sets `ASK_AI_FOOTER_ENABLED` to true.
- #4192 (click tracking) is merged into `acceptance`, and `acceptance` is merged into this branch (merge, not rebase). The merge was clean: #4192 edits `handleClick` and the imports, this change only the JSX return.
- The GTM tag "GA4 Event - Ask AI click" must be published before the buttons go live, or the first clicks are not counted.

## Rolling back

Set `ASK_AI_FOOTER_ENABLED` to `false` in `features/askai/constants/askAiFeatureFlag.js` and change the test back to "ships switched off" / `toBe(false)`. The Footer renders nothing for the row, and no other code depends on it.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P4 (5/10) | features/askai/components/AskAiFooterRow.jsx | Open finding from the #4170 review (toast under the header). Confirmed in the code and fixed here, see below. | Fixed in this change. |

## Decisions and why (no comments in code, so the reasons live here)

- **Flag set to true, one line.** The "ships switched off" test became "ships switched on", so a rollback is the flag plus the test name. `Footer.test.js` mocks the flag and needs no change.
- **Toast anchor.** `.main-footer` has `position: relative; z-index: 950` (footer.scss), which makes it a stacking context. The toast has `z-index: 1000`, but that only counts inside the footer, so against the page it is 950. The header is `position: fixed; z-index: 1200; height: 90px` (header.scss). The toast is `position: fixed; top: 1%; margin-top: 10px`, so on a 900px high viewport it sits about 19px from the top, entirely under the header. The user would click a button and never see the message, including the paste hint for Gemini and DeepSeek.
- **Why a wrapper and not a z-index.** The footer's stacking context caps the toast, so no z-index on the toast can beat the header. The toast has to be placed below the header instead.
- **How the anchor works.** `.toastAnchor` (AskAiFooterRow.module.css) is `position: fixed; top: var(--app-header-h, 120px); left: 0; right: 0; height: 0` with `transform: translateZ(0)`. A transform makes the anchor the containing block for fixed descendants, so the toast's own `top: 1%` and `right: 1%` resolve against the anchor, which starts at the bottom edge of the header. The Toast component and the global styles are unchanged.
- **Why `--app-header-h`.** Karim's review point. `Header.js` (line 114) sets `--app-header-h` on `document.documentElement` to the real header height and keeps it current with a `ResizeObserver` and a resize listener, so the variable is available on `:root` and other styles already use it. This replaces the hardcoded 120px, which was only right for the tallest case (header.scss: 90px above 1150px, `min-height: 90px` up to 768px, `min-height: 120px` at 768px and below) and left a gap of about 30px on desktop. The 120px stays as the fallback for the moment before the header has set the variable. On mobile listing pages the header shrinks while scrolling, but `--app-header-h` stays the full height, so the toast sits lower there and is still visible.
- **The shared Toast adds its own offset on small screens.** `toast_styling.module.css` sets `top: 146.66px` up to 575px and `top: 151.76px` from 768px to 991px, on top of the anchor. Inside the anchor these values add to the header height, so on phones and small tablets the toast sits lower than the header edge, but still below the header and visible. Changing the shared Toast is out of scope.
- **Only the JSX return changed in AskAiFooterRow.jsx**, to keep the merge with #4192 easy.
- **Jest cannot test the anchor** (CSS modules are mocked). Re-checked by hand after the --app-header-h change at 1440px, 768px and 375px: the toast shows below the header at all three widths (lower on phones, still visible).

## Mutation check

| Injected defect | Failing tests |
|---|---|
| flag set back to false | "ships switched on" |

After the revert all 71 askai and footer tests pass. The full web suite passes except the known baseline `panoramaElitePagesPin.test.jsx` (4 snapshots). `websiteEditorPageSiteProperties` timed out under full-suite load and passes alone (16 tests). The anchor wrapper has no test, see above.

## Review points from #4192 (Karim), added here

- New test "still pushes exactly one ask_ai_click when the clipboard is missing" and "... when the browser denies the clipboard write": the event counts clicks, not copies. Mutation check: removing the `trackEvent` call makes both fail (11 tests in the component file fail in total); reverted afterwards.
- "never puts the prompt text in the pushed event" first asserts exactly one pushed event and that its keys are exactly event, ai_provider, ai_strategy, site_language and click_location, then that the prompt text is not in it. Before, it also passed with an empty dataLayer.
- Full web suite after the merge: only the known baseline `panoramaElitePagesPin.test.jsx` failed on its own. `eliteSitePropertyRequestPage` and `websiteEditorPageSiteProperties` failed under full-suite load and pass alone (49 tests).

## Not in scope

- Click tracking: #4192.
- A header-height CSS variable shared by the header and the toast anchor. It would remove the hardcoded 120px, but it touches global styling.
- Native-speaker check of the nl, de and es texts, as noted in the #4170 review.
