# feat(messaging): send the host's reply on WhatsApp when the guest last wrote there

Pull request: #4259
Scope: Email, SMS and WhatsApp channels (step 3: WhatsApp replies)
Follows: #4251 (a known guest's WhatsApp messages in the booking conversation)
Reviewed commits: the branch feat/whatsapp-reply-from-booking-chat
Result: no blocking findings

## What changes

```
host sends in a booking conversation
        │
        ▼
switch on? ── no ───────────────────────────────────────────────▶ Domits (as before)
        │ yes
        ▼
guest's last message came in on WhatsApp < 24 h ago? ── no ─────▶ Domits
        │ yes
        ▼
host's WhatsApp still connected? ── no ─────────────────────────▶ Domits
        │ yes
        ▼
connection belongs to this host? ── no ─────────────────────────▶ 403, nothing stored
        │ yes
        ▼
send to the guest's WhatsApp number ──▶ stored in the booking conversation
                                         sent, or failed with the WhatsApp error (502)
```

A failed reply keeps the WhatsApp number and connection in its metadata, so a retry goes to WhatsApp again.

Two refactors make this easy and change no behaviour:
- The `WHATSAPP_GUEST_LINK_ENABLED` check moved to `whatsappGuestLink.js`, so the webhook and the send path use the same switch.
- `sendMessage` picks the delivery (`resolveDelivery`) before sending, instead of reading the channel from the request.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | messageService.js `sendMessage` | The lookup of the guest's last message ran on every host message, also with the switch off, and broke two existing tests. | Fixed: the lookup only runs with the switch on. Test added. |
| P1 (9/10) | messageService.js `retryMessage` | A failed WhatsApp reply could not be retried, because retry used the platform of the thread (Domits) and refused with 409. | Fixed: retry reads the WhatsApp number and connection from the message. Tests added. |
| P2 (8/10) | integrationAccountRepository.js `disconnect` | A disconnect keeps the row with status `DISCONNECTED` and no credentials. For 24 hours every host reply would fail on WhatsApp. | Fixed: a disconnected connection sends on Domits. Test added. |
| P2 (8/10) | messageService.js `resolveDelivery` | The connection in the message metadata could belong to another host. | Covered: 403 and nothing stored. Test added. |
| P1 (9/10) | messageService.js `readWhatsAppReplyTarget` | A Domits message stores the metadata from the request body, so a guest could put a WhatsApp number in it and decide where the host's reply goes (review). | Fixed: the target is only read from a row with direction INBOUND and sender type GUEST, which only the webhook sets. Test added. |
| P2 (8/10) | messageService.js `sendMessage` | A host reply sent with only a booking id always went on Domits, because the delivery used the thread id from the request (review). | Fixed: the delivery uses the resolved thread. Test added. |
| P3 (7/10) | messageService.js `readWhatsAppReplyTarget` | The 24 hours counted from when Domits stored the guest's message, not from when the guest sent it (review). | Fixed: the time on the message is used, and the stored time only when it is missing. Test added. |
| P3 (7/10) | messageService.js `retryMessage` | A retry after the host disconnected WhatsApp failed at WhatsApp without a clear message (review). | Fixed: refused with 409 and a message that says to connect WhatsApp again. Test added. |
| P3 (8/10) | messageService.js `toWhatsAppReplyPayload` | A reply with only `text` and no `content` was stored with its text but reached WhatsApp without it (review). | Fixed: the text is used when there is no content. Test added. |
| P3 (7/10) | messageService.js `retryMessage` | A retry after 24 hours was refused by WhatsApp and stayed failed without a reason (review). | Fixed: refused with 409 and a message that says to send a new message on Domits. Test added. |
| P3 (6/10) | messageRepository.js `getLatestIncomingMessage` | The guest's last message is picked by the time Domits stored it, so a WhatsApp message that arrives late can win from a newer Domits message (review). | Accepted: the reply then still goes to a guest who wrote on WhatsApp in the last 24 hours, and it stays in the booking conversation. |
| P3 (6/10) | messageService.js `findWhatsAppReplyTarget` | With the switch on, each host message in a booking conversation reads one extra row. | Accepted: one row by thread and recipient, ordered by time. |
| P3 (6/10) | WhatsApp text limit | WhatsApp refuses text over 4096 characters, Domits does not. | Accepted: refused as a failed reply with the WhatsApp error. |

## What already exists

- `getLatestIncomingMessage` (used for the read receipts) finds the guest's last message.
- The WhatsApp provider adapter, `buildStoredMetadata`, the failed or sent status and the 502 come from the existing external send path.
- `claimFailedMessageForRetry` and `updateDeliveryResult` from the existing retry.

## Failure modes

| Path | Failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Send on WhatsApp | Meta refuses or times out | yes | stored as failed with the error, 502 | a failed reply with retry |
| Retry on WhatsApp | Meta refuses again | yes (existing retry tests) | stored as failed again | the same |
| Host disconnected WhatsApp | no credentials | yes | sent on Domits | the reply in Domits |
| Retry after a disconnect | no credentials | yes | refused with 409, message stays failed | a failed reply that can be retried after connecting again |
| Guest puts WhatsApp details in a Domits message | false metadata | yes | ignored, sent on Domits | the reply in Domits |
| Switch turned off | none | yes | sent on Domits, retry refused with 409 | the reply in Domits |
| Connection of another host | wrong metadata | yes | 403, nothing stored | an error, nothing sent |
| Guest wrote more than 24 hours ago | outside the window | yes | sent on Domits | the reply in Domits |

## Not in scope

- A WhatsApp mark on each message in the chat screen: #4272.
- An index on `platformMessageId`, a limit on profile reads at the same time, and a note for the host when WhatsApp is disconnected (review). They only matter with the switch on, so the runbook lists them as steps before that.
- Template messages after 24 hours: needs approved templates in Meta.
- Replies on WhatsApp in the separate WhatsApp thread: that already works through the existing external send path.
