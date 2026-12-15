# fix(messaging): refuse a new conversation when the recipient is not the guest

Pull request: fill in when opened
Follows: the review of #4289
Reviewed commits: the branch fix/new-conversation-guest
Result: no blocking findings

## Why

When a host starts a conversation without a booking, the request can have a `recipientId` and a `guestId`. They were not compared. With two different people, the conversation belongs to one guest and the message is addressed to the other. With the email channel on (#4289), the email would go to the wrong person.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | messageService.js `resolveHostMessageContext` | `guestId` and `recipientId` can be two different people. | Fixed: the request is refused with 403, the same as in the other ways to start a conversation. Test added. |
| P2 (7/10) | messageService.js `resolveHostMessageContext` | On WhatsApp and Channex the recipient can be an address on that platform, and not the id of the guest. | The check is only for Domits conversations. |

## Failure modes

| Path | Failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Start a conversation | two different people | yes | 403, nothing is stored | the message is not sent. The website sends the same person in both, so this only happens with a wrong or changed request |

## Not in scope

- The other small points of the review of #4289.
