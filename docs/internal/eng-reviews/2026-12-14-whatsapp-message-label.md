# feat(messages): show which messages in a booking conversation came in or went out on WhatsApp

Pull request: fill in when opened
Scope: Email, SMS and WhatsApp channels (step 4: WhatsApp label)
Follows: #4251 and #4259, which store the channel in the message metadata. This PR does not need them to be merged first.
Reviewed commits: the branch feat/whatsapp-message-label
Result: no blocking findings

## What changes

```
message metadata ── channel WHATSAPP? ── no ──▶ no label
        │ yes
        ▼
open conversation is a booking conversation (DOMITS)? ── no ──▶ no label, the contact already has one
        │ yes
        ▼
"WhatsApp" label next to the time, on guest messages and host replies
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (9/10) | ChatScreen.jsx `buildSettledMessage` | The metadata of the saved message was dropped, so a host reply only got its label after a reload. | Fixed: the saved metadata is kept. Test added. |
| P3 (8/10) | ChatScreen.jsx | In a separate WhatsApp thread every message would repeat the label that the contact already has. | Fixed: only shown in a booking conversation. Test added. |
| P3 (7/10) | messageChannel.js | A Domits message stores the metadata from the request, so a sender could give their own message a WhatsApp label. | Accepted: the label is display only. Where a reply is sent is decided in the backend, from messages the webhook stored (#4259). |

## What already exists

- The WhatsApp label on a contact in the list (`ContactItem.jsx`). The message label uses the same colours.
- `metadata.channel`, already sent with the message history and the live messages.

## Failure modes

| Path | Failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Read the metadata | empty or broken JSON | yes | treated as no channel | the message without a label |
| Reply fails on WhatsApp | status failed | existing retry tests | the label and Retry are both shown | which channel failed |

## Not in scope

- Labels for other channels: only WhatsApp messages can be in a booking conversation today. Email is next.
- A note at the text field that says where the reply will go.
