# chore(messages): remove the files only the old Hostchat page used

Pull request: to be opened (stacked on the Hostchat removal; merge after it)
Reviewed commits: the branch chore/remove-unused-template-manager
Result: no blocking findings

## What changes

Removed, because only `Hostchat.js` (removed in the previous PR) imported them:

- `features/hostdashboard/hostmessages/components/TemplateManager.js` and `.scss`: kept templates in memory only.
- `features/hostdashboard/hostmessages/store/templates.js`: four example templates.
- `features/hostdashboard/contactModal.js` and `.css`
- `features/guestdashboard/chat/ContactItem.js`: the live inbox uses `components/messages/ContactItem`, the old guest chat uses `ContactItem_Guest`.

## Check

- `git grep` finds no import of any of these files in `frontend/web/src`, tests and styles included.
- Jest for `components/messages`, `features/hostdashboard` and `features/guestdashboard`: 275 of 276 suites pass. `website/tests/panoramaElitePagesPin.test.jsx` fails with 4 tests on acceptance as well, without this change.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (7/10) | store/templates.js | The four example texts could be useful for the saved templates (#2260). | Accepted: they stay in git history and can be copied into the templates page when it is built. |
| P3 (6/10) | order | Removing these files before `Hostchat.js` is gone would break the build. | Stacked on the Hostchat removal; merge only after it is in acceptance. |

## Not in scope

- The old guest chat in `features/guestdashboard/chat`.
