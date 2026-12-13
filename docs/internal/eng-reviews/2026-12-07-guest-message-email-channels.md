# feat(messaging): email the host about Channex and WhatsApp guest messages (#2260)

Pull request: to be opened
Issue: #2260 (messaging preferences: "Email me when a guest sends a message")
Follows: #4148 (the same email for Domits messages)
Reviewed commits: the branch feat/guest-message-email-channels
Result: no blocking findings

## What changes

```
Channex webhook ──▶ message saved ──▶ booking linked to the thread ──┐
WhatsApp webhook ──▶ message saved ───────────────────────────────────┤
Domits /send ──▶ message saved ───────────────────────────────────────┤
                                                                      ▼
                     GuestMessageNotifier: switch ▶ burst ▶ setting ▶ channel shown in the inbox? ▶ email
```

Only new guest messages get an email. A webhook that arrives twice stores nothing the second time, so it sends nothing.
A slow email is now logged as `GUEST_MESSAGE_EMAIL_TIMED_OUT` instead of `GUEST_MESSAGE_EMAIL_FAILED` (review note on #4148).

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (9/10) | channexWebhookService.js `handleWebhookEvent` | Many message webhooks have no `booking_id`; the booking is often linked earlier by `message_thread_booking_assigned`. Passing the id from the payload would miss that link. | Fixed: the notifier reads platform and booking from the thread itself. |
| P2 (8/10) | channexWebhookService.js `handleWebhookEvent` | Before the booking is linked, the booking platform is unknown. | Fixed: the email is asked for after `updateThreadBookingId`. Test checks the order. |
| P3 (9/10) | messageRepository.js `createMessageIfNotExists` | A replayed webhook must not send a second email. | Fixed: ingestion returns only the inbound messages it stored. Test added. |
| P3 (7/10) | ingestionService.js | Returning the stored messages inside `response` would send ids and times back to Channex and Meta. | Fixed: they sit next to `response`, which is the only part sent back. Test added. |
| P3 (7/10) | guestMessageNotifier.js `isHiddenInInbox` | The inbox shows every channel when preferences cannot be read. | Accepted the other way round for email: no email, and it is logged. An email the host did not want is worse; the message is still in the inbox. |
| P3 (6/10) | channexWebhookService.js | When `updateThreadBookingId` throws, the webhook fails and Channex retries. The retry stores nothing, so no email is sent for that message. | Accepted: rare, and the message is in the inbox. |
| P3 (5/10) | webhooks | The email can add up to 3 seconds to a webhook. | Accepted: one message per Channex event. Well within the webhook time limits. |

## What already exists

- `findHiddenPlatforms` and `isThreadHidden` from the inbox filter (#4128, #4134), so the email and the inbox decide the same way.
- `findBookingDetailsForHostBookings` for the booking source, as the inbox uses it.
- The notifier, its switch, burst check, setting and 3 second cap from #4148.

## Failure modes

| Path | Failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Read inbox channels | database error | yes | logged, no email | the host gets no email, the message is in the inbox |
| Read thread or booking | slow | yes (3 s cap) | `TIMED_OUT` logged | the same |
| Channex message before booking linked | platform unknown | yes | follows the inbox rule | email unless all four booking platforms are off |
| Replayed webhook | duplicate | yes | nothing stored, nothing sent | nothing |

## Not in scope

- A queue for emails. The 3 second cap is enough while the switch is off by default.
- Links per environment. The Lambda is shared by acceptance and main.
- SMS and in-app notifications.
