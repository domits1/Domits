# feat(footer): push an ask_ai_click event to the GTM dataLayer (#3024)

Pull request: not opened yet (stacked on #4170)
Issue: #3024
Reviewed commit: staged diff of "feat(footer): push an ask_ai_click event to the GTM dataLayer (#3024)"
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P4 (5/10) | features/askai/components/AskAiFooterRow.jsx:41 | `language` is an optional prop, so `site_language` would be `undefined` if a caller left it out. | Accepted. `Footer` always passes it, and an `undefined` value is dropped by GTM, not sent as a wrong value. |
| P4 (4/10) | features/askai/components/AskAiFooterRow.jsx:59 | The event fires on every `onClick`, including modifier-key clicks that still open the link. | Accepted. Each of those opens the AI, so it is a real Ask AI click. |

## Decisions and why (no comments in code, so the reasons live here)

- **Stacked on #4170.** The row and its flag come from #4170. This branch is based on `feature/3024-ask-ai-buttons`. Change the base to `acceptance` after #4170 merges.
- **Own helper in `src/utils/trackEvent.js`.** The code has no `gtag()`. GA4 is configured inside GTM, so the app only pushes to `dataLayer`. The helper is global because it is not tied to a feature.
- **`globalThis`, not `window`.** The GTM snippet in `public/index.html` also uses `globalThis`, and Sonar does not flag it.
- **Tracking can never break a click.** `trackEvent` wraps the push in try/catch and returns `true` or `false`. A blocked or broken `dataLayer` must not stop the copy or the toast.
- **The copy stays the first statement.** `handleClick` starts `copyTextToClipboard(prompt)` first, keeps the promise, pushes the event, and only then awaits the promise. The clipboard write still starts while the browser counts the click, and a slow or failed clipboard cannot delay or lose the event. A test checks the call order.
- **`site_language`, not `language`.** GA4 already has a built-in `language` dimension (the browser language). A custom parameter with that name would be confusing.
- **No prompt text and no personal data.** The event holds the provider id, the strategy, the site language and the click location. A test checks that the prompt text is not in the event.
- **Names in a constants file.** The event name and the parameter names live in `features/askai/constants/askAiTracking.js`, because the GTM variables and the GA4 dimensions must match them exactly. A rename in one place is then a rename in the code, the tests and the doc.
- **The event fires when the click happens, also if the copy fails.** The event counts clicks on the AI links, not successful copies.
- **The flag stays false.** The buttons are not visible, so no event is sent, until `ASK_AI_FOOTER_ENABLED` is turned on in a separate change.

## Mutation check

Each defect was injected on its own, the askai and trackEvent tests were run, and the change was reverted.

| Injected defect | Failing tests |
|---|---|
| event name changed to `ask_ai_clickX` | 6 (one per provider) |
| `ai_provider` set to the provider name instead of the id | 6 (one per provider) |
| catch replaced by a `finally` that always returns true | "returns false and does not throw when push throws" |
| the push moved before the copy | "starts the clipboard write before the dataLayer push" |

After the revert all 93 askai and trackEvent tests pass. The full web suite passes except the known baselines: `panoramaElitePagesPin.test.jsx` (4 snapshots) and `websiteEditorPageSiteProperties`, which timed out under full-suite load and passes alone (16/16).

## GTM setup (manual, outside the repo)

This PR only pushes the event. Nothing is sent to GA4 until the container is set up in the GTM web UI (container GTM-NKNTZVVX).

1. **Data Layer Variables.** Create four variables of type "Data Layer Variable", version 2: `ai_provider`, `ai_strategy`, `site_language`, `click_location`. The variable name is the same as the data layer key.
2. **Trigger.** Type "Custom Event", event name `ask_ai_click`, fires on "All Custom Events".
3. **Tag.** Type "Google Analytics: GA4 Event", with the existing GA4 configuration tag, event name `ask_ai_click`. Add the four parameters (`ai_provider`, `ai_strategy`, `site_language`, `click_location`), each set to its Data Layer Variable. Fire it on the trigger from step 2.
4. **Test.** Set the flag to true locally (do not commit it), run `npm start`, open GTM Preview mode on `http://localhost:3000`, click each of the six links and check that the tag fires with the right parameters. Publish the container only after Stefan's OK.
5. **GA4.** In Admin, Custom definitions, register `ai_provider` and `site_language` as custom dimensions with event scope. `ai_strategy` and `click_location` can be added the same way if they are needed in reports. A new custom dimension only fills from the day it is registered.

## Not in scope

- The GTM trigger, tag and variables, and the GA4 dimensions: set up by hand in the web UIs, steps above.
- Turning the flag on: a separate decision after the hand tests and the native-speaker check of nl, de and es (see the eng-review of #4170).
- A consent-mode check of the GTM container: the event holds no personal data, and consent is handled in the container.
