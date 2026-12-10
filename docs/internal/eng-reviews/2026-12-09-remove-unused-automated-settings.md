# chore(messages): remove the unused AutomatedSettings panel

Pull request: to be opened
Reviewed commits: the branch chore/remove-unused-automated-settings
Result: no blocking findings

## What changes

Removed, because nothing imports `AutomatedSettings.js` and the other files are only used by it:

- `components/messages/AutomatedSettings.js`: an old automation panel that saved settings in the browser.
- `components/messages/components/eventsAndTriggers.js`, `customization.js`, `scheduling.js`, `preview.js`
- `components/messages/automationConfig.js` and `components/messages/utils/mockData.js`

Automations live in the Automations tab (`hostmessages/automations/AutomationsPage.jsx`) and the `AutomatedMessaging` Lambda; nothing there uses these files.

## Check

- `git grep` finds no import of any of these files in `frontend/web/src`, tests and styles included.
- Jest for `components/messages` and `features/hostdashboard/hostmessages`: 22 suites, 369 tests passing.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (5/10) | messagesV2.scss | It may still hold styles only this panel used. | Accepted: removing styles needs a visual check of the inbox; not in this PR. |

## Not in scope

- The Hostchat page and the files only it used: their own PRs.
- Unused styles in `messagesV2.scss`.
