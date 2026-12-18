# feat(messages): show which messages in a booking conversation came in by email

Pull request: fill in when opened
Scope: Email, SMS and WhatsApp channels (email channel, step 4: Email label)
Follows: #4272, which added the WhatsApp label. #4293 stores the channel of an email. This PR does not need it to be merged first.
Reviewed commits: the branch feat/email-message-label
Result: no blocking findings

## What changes

```
message metadata ── channel WHATSAPP or EMAIL? ── no ──▶ no label
        │ yes
        ▼
open conversation is a booking conversation (DOMITS)? ── no ──▶ no label
        │ yes
        ▼
"WhatsApp" or "Email" label next to the time
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (8/10) | messageChannel.js | The channel can come from the request of the sender. With a normal object, a name like `constructor` would return a function as the label. | Fixed: a `Map` only knows the two channels. Test added. |
| P2 (8/10) | useFetchMessages.js `transformApiMessage` | A message without a platform gets its platform from `metadata.channel`, so here `EMAIL`. A reply must not be sent with that platform. | No change needed: a reply uses the platform of the conversation (`ChatScreen.jsx` `resolvedPlatform`), and the contact list does too. |
| P3 (7/10) | messageChannel.js | A sender could give their own message an Email label. | Accepted: the label is display only, the same decision as in #4272. |

## What already exists

- The label next to the time and its style (`message-channel`). Both labels use it.
- `metadata.channel`, already sent with the message history and the live messages.

## Failure modes

| Path | Failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Read the metadata | empty or broken JSON | yes | treated as no channel | the message without a label |
| Read the channel | a channel without a label | yes | no label | the message without a label |

## Not in scope

- A label on host replies that were also emailed. Not every reply is emailed, so this belongs to the rule for when a guest gets an email.
- Always emailing the reply when the guest last wrote by email. That is a backend change on top of #4289 and #4293.
- SMS: it can be added as one line when that channel exists.
