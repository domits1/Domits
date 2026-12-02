# feat(messaging-preferences): let a host switch inbox channels on and off (#2260)

Pull request: to be opened (after #4109)
Issue: #2260 (messaging preferences: a host chooses which channels show in the Unified Inbox)
Reviewed commit: staged diff on feat/messaging-preferences-screen
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (7/10) | MessagingPreferencesPage.jsx `toggle` | Two quick clicks on different switches could send two saves whose answers arrive out of order. | Fixed: every switch is disabled while one save runs. |
| P3 (6/10) | MessagingPreferencesPage.jsx errors | Error texts follow the user-facing error rule (#4057): what happened and what to do next. The API message is not shown, because it is meant for developers. | Accepted. |
| P3 (5/10) | MessagingPreferencesPage.jsx `CHANNEL_TEXT` | A platform the screen does not know yet (EMAIL, SMS later) shows its code as the name. | Accepted: the API only returns DOMITS, CHANNEX and WHATSAPP today; the email and SMS work adds their texts. |

## Second change: design of the live inbox

The page now follows the live inbox instead of a plain list: a rounded card with a soft shadow, an icon per channel (the Domits logo used in the inbox, a globe for booking platforms, WhatsApp), the green platform pill, a "Shown" or "Hidden" label next to each switch, a grey row for a hidden channel, a "2 of 3 channels shown" counter and "Changes save automatically" below the list. Domits shows a lock with "Always on" instead of a disabled switch. The Channex row is called "Booking platforms" with a Booking.com pill, since Booking.com is the only connected platform.

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (6/10) | MessagingPreferencesPage.jsx `CHANNEL_TEXT.CHANNEX.pills` | The Booking.com pill is fixed text. When Airbnb or Expedia is connected through Channex, the row still only names Booking.com. | Accepted: Booking.com is the only connected platform; the per-platform split changes this row. |
| P3 (5/10) | MessagingPreferencesPage.jsx locked row | Domits no longer has a switch, so a screen reader hears "Domits ... Always on" instead of a disabled switch. | Accepted: clearer than a switch that cannot be used. Test changed to check there is no Domits switch. |
| P3 (5/10) | messagingPreferences.scss mobile rules | Below 600px the switch moves under the text, lined up with it. Checked with the rendered mock-up, not on a phone. | Accepted: to be checked on mobile, tablet and desktop for the PR's Responsiveness list. |
| Size | whole pull request | About +540 lines, most of it SCSS for the new design. Over the 300-line aim, under the 1000-line limit. | Accepted: the page, its styles and its tests belong together; the inbox preview was moved out to keep it smaller. |

## Not in scope

- Refreshing an open inbox tab after a change; the inbox loads its threads again when the host opens it.
- Per-platform switches for Airbnb, Booking.com and Expedia separately. Threads store CHANNEX, and the booking source is only known through the linked booking. Only Booking.com is connected today; the split comes with the backend change when a second platform is added.
- An inbox preview next to the channels, as in the design mock-up. It needs the host's threads on this page; it gets its own pull request.
