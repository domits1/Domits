# feat(messaging-preferences): let a host switch inbox channels on and off (#2260)

Pull request: #4129 (the API is #4109 and the inbox filter is #4128, both merged)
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
| Size | whole pull request | +538 lines, most of it SCSS for the new design. Over the 300-line aim, under the 1000-line limit. | Accepted: the page, its styles and its tests belong together; the inbox preview was moved out to keep it smaller. |

## Third change: a card per platform, like Distribution

The list becomes a grid of cards in the style of the Distribution page: the platform logo top left (the same images as Distribution), a status badge top right, the name, one line of text and the switch bottom right. There is a card for Domits, Booking.com, Airbnb, Vrbo, Expedia and WhatsApp. Booking.com uses the CHANNEX choice. Airbnb, Vrbo and Expedia are not connected yet: they show "Not connected" and a disabled switch, the same way Distribution shows a platform that is not connected. While a save runs, that card's badge says "Saving...".

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (7/10) | MessagingPreferencesPage.jsx `CHANNEL_CARDS` BOOKING_COM | The Booking.com switch saves CHANNEX, which covers every platform that comes in through Channex. Once Airbnb or Expedia is connected through Channex, switching Booking.com off would also hide those guests. | First accepted, then raised in review. Fixed: see "Review answers (#4129)". |
| P3 (6/10) | MessagingPreferencesPage.jsx not connected cards | The cards say "Not connected" for every host, even a host who connected Airbnb or Vrbo in Distribution. | Accepted: their messages arrive as CHANNEX and show under Booking.com's switch. The card text changes with the per-platform split. |
| P3 (5/10) | messagingPreferences.scss | The card look repeats parts of HostChannelDistribution.css instead of using its `chdist-` classes. | Accepted: those classes belong to the Distribution feature; sharing them would tie the two pages together. |
| P3 (4/10) | messagingPreferences.scss grid | Three columns above 1100px, two below, one below 640px. Checked with the rendered page at 1160px only. | To check on mobile, tablet and desktop for the PR's Responsiveness list. |

## Fourth change: Channex label, no "Not connected" state

After a look in the browser, the "Not connected" badges and the channel counter are removed. Booking.com, Airbnb, Vrbo and Expedia carry a "Channex" label with the Channex logo (`images/icon-channex.png`, the icon from channex.io), so the host sees which channels come in through Channex. Airbnb, Vrbo, Expedia and WhatsApp keep a switched-off, disabled switch until they are connected. The "Saving..." badge is gone; while a save runs every switch is disabled.

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (6/10) | MessagingPreferencesPage.jsx WhatsApp card | WhatsApp is shown switched off for every host, also for a host who connected WhatsApp Business. Its threads still follow the saved WHATSAPP choice, which nobody can change here. | Accepted for now as a product choice. Not checked: whether a host already has WhatsApp Business connected. For such a host the card says off while the inbox still shows the threads, so the card should use the WHATSAPP choice before WhatsApp is promoted to hosts. Fixed later: see "Review answers (#4129)". |
| P3 (5/10) | disabled switches | A disabled switch has no text that says why it cannot be used. | Accepted: product choice after a look in the browser; the page should stay clean. |
| P3 (5/10) | images/icon-channex.png | A third-party logo, taken from channex.io. | Accepted: Channex is our channel manager partner; the logo is used the same way as the Booking.com and Airbnb icons. Mentioned in the pull request. |

## Review answers (#4129)

| Reviewer point | Answer |
|---|---|
| Switching Booking.com off also hides Airbnb, Vrbo and Expedia, and the page does not say so. | Fixed. The Booking.com card says its switch also covers Airbnb, Vrbo and Expedia for now. Those three cards show the saved CHANNEX state and say they follow the Booking.com switch. Their switches stay disabled. |
| The WhatsApp card always looks off while its threads show in the inbox. | Fixed. The card uses the saved WHATSAPP choice and its switch works. It is on until the host switches it off, the same as the inbox. The test fails without the change. |
| File an issue for the per-platform split. | To be opened: the backend keeps one CHANNEX choice until then. |
| Make sure Jest runs. | The "build" check runs `npm test` before the build. |
| SonarCloud S6772: unclear spacing next to the Channex logo. | Fixed: the label text has its own element. |

Size after these changes: about 590 added lines, under the 1000-line limit.

## Not in scope

- Refreshing an open inbox tab after a change; the inbox loads its threads again when the host opens it.
- Making the Airbnb, Vrbo and Expedia switches work. Threads store CHANNEX, and the booking source is only known through the linked booking; the backend split comes when a second platform is connected.
- An inbox preview next to the channels, as in the design mock-up. It needs the host's threads on this page; it gets its own pull request.
