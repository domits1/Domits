# feat(messaging-preferences): let a host switch inbox channels on and off (#2260)

Pull request: to be opened (after the client pull request)
Issue: #2260 (messaging preferences: a host chooses which channels show in the Unified Inbox)
Reviewed commit: staged diff on feat/messaging-preferences-screen
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (7/10) | MessagingPreferencesPage.jsx `toggle` | Two quick clicks on different switches could send two saves whose answers arrive out of order. | Fixed: every switch is disabled while one save runs. |
| P3 (6/10) | MessagingPreferencesPage.jsx errors | Error texts follow the user-facing error rule (#4057): what happened and what to do next. The API message is not shown, because it is meant for developers. | Accepted. |
| P3 (5/10) | MessagingPreferencesPage.jsx `CHANNEL_TEXT` | A platform the screen does not know yet (EMAIL, SMS later) shows its code as the name. | Accepted: the API only returns DOMITS, CHANNEX and WHATSAPP today; the email and SMS work adds their texts. |

## Not in scope

- Refreshing an open inbox tab after a change; the inbox loads its threads again when the host opens it.
- Per-platform switches for Airbnb, Booking.com and Expedia separately; threads only store CHANNEX today.
