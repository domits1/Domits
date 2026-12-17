# feat(messages): tell the host when a reply to a WhatsApp message only goes on Domits

Pull request: #4283
Scope: Email, SMS and WhatsApp channels (before the WhatsApp switch goes on)
Follows: #4259, where a reviewer asked for a visible note when WhatsApp is disconnected
Reviewed commits: the branch feat/whatsapp-reply-channel-note
Result: no blocking findings

## What changes

```
host opens a booking conversation
        │
        ▼
guest's last message came in on WhatsApp? ── no ──▶ no note
        │ yes
        ▼
WhatsApp connected? ── no ──▶ "Your WhatsApp is not connected, ..."
        │ yes, or not known
        ▼
message older than 24 hours? ── yes ──▶ "... more than 24 hours old, ..."
        │ no
        ▼
no note, the reply goes on WhatsApp
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (9/10) | Messages.js | The existing check says "not connected" when the request fails, and "connected" when WhatsApp needs a reconnect. The note would be wrong in both cases. | Fixed: the note uses the status of the connection and shows nothing when it is not known. Tests added. |
| P1 (10/10) | Messages.js | Found in review: the list replaces the stored status with the state of the token, so `CONNECTED` never arrives. Every host with a working connection would read that WhatsApp is not connected. The mocked status in the tests hid it. | Fixed: `HEALTHY` and `TOKEN_EXPIRING_SOON` mean connected, `RECONNECT_REQUIRED` means not connected, everything else is not known. The tests use the real values. |
| P2 (9/10) | messageChannel.js `findDomitsOnlyReason` | Found in review: a host who is the guest in another booking would see the note after that other host replied on WhatsApp. | Fixed: the last message has to come in from a guest, the same check as the backend. Test added. |
| P2 (8/10) | ChatScreen.jsx | Guests use the same chat screen, and a host reply can be a WhatsApp message. The guest would then see the note. | Fixed: only shown to the host. Test added. |
| P3 (7/10) | messageChannel.js `findDomitsOnlyReason` | The rule for where a reply goes is now in the backend and in the frontend. | Accepted: the backend decides, the note only explains. A wrong note does not change where the reply goes. |
| P3 (6/10) | ChatScreen.jsx | The note does not know whether the switch is on. After the switch is turned off again, a recent WhatsApp message shows no note while the reply goes on Domits. | Accepted: turning it off is a manual step, and it only concerns messages of the last 24 hours. |

## Failure modes

| Path | Failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Load the connections | request fails | yes | status not known | no note about the connection |
| WhatsApp disconnected while the inbox is open | old status | no | correct after a reload, the backend still sends on Domits | no note until the reload |

## Not in scope

- Template messages after 24 hours: needs approved templates in Meta.
- Translations: the chat screen has no translated texts yet.
