# chore(messages): remove the unused Hostchat page

Pull request: to be opened
Reviewed commits: the branch chore/remove-unused-host-chat
Result: no blocking findings

## What changes

`frontend/web/src/features/hostdashboard/Hostchat.js` (732 lines) is removed. It is the old host chat on GraphQL. The live inbox is `components/messages/Messages`, routed from `HostMessagingPage.jsx`.

## Check

- `git grep` finds no import of `Hostchat` in `frontend/web/src`, tests and styles included. The `hostChat` and `hostchatbot` names in `ChatScreen.test.js`, `AccommodationTile.js` and the Cypress tests are other things.
- Jest for `components/messages` and `features/hostdashboard/hostmessages`: 22 suites, 369 tests passing.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (8/10) | size | Removing everything that only Hostchat used is 1,369 lines, over the 1,000-line limit. | Split: this PR removes the page; the files only it used (`TemplateManager`, `store/templates.js`, `contactModal`, the old guest `ContactItem`) go in the next PR, after this one is merged. |

## Not in scope

- `AutomatedSettings.js` and its parts: unused too, removed in their own PR.
- The old guest chat in `features/guestdashboard/chat` (`Chat.js`, `Chatprototype.js`, `mostpros`): not imported from outside its folder, to look at separately.
