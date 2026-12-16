# feat(messaging): email the guest when the host writes

Pull request: #4289
Scope: Email, SMS and WhatsApp channels (email, step 2)
Builds on: #4281 and #4286
Reviewed commits: the branch feat/email-host-message-to-guest
Result: no blocking findings. Off until `EMAIL_CHANNEL_ENABLED` is `true`.

## What happens

```
host sends a message
        │
        ▼
goes out on WhatsApp or a booking platform? ── yes ──▶ no email
        │ no
        ▼
is the recipient the guest of the stored conversation? ── no ──▶ no email, logged
        │ yes
        ▼
a booking, or did the guest ever write to this host? ── no ──▶ no email, logged
        │ yes
        ▼
guest has an account and an unread message that was emailed in the last hour? ── yes ──▶ no email
        │ no
        ▼
email address: the booking first, then the guest's profile
        │
        ▼
EmailNotificationService, Reply-To: the address of this conversation
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | backend/infrastructure/EmailNotificationService-source/index.mjs | The deploy workflow only deploys `backend/functions`, so this file is uploaded by hand. With the old version live, the reply address is ignored and answers still go to the Gmail inbox. | Upload it before the switch goes on, see the steps below. |
| P2 (9/10) | hostMessageNotifier.js | Guests of website bookings have no account, so they cannot open Domits to read a message that was skipped. | Fixed: they get an email for every message. Test added. |
| P2 (8/10) | hostMessageNotifier.js | A slow or failed email could fail the host's message. | Fixed: 3 seconds at most, errors are only logged, without the email address. Tests added. |
| P2 (8/10) | messageService.js | A reply on WhatsApp or a booking platform would reach the guest twice. | Fixed: no email for those. Tests added. |
| P3 (8/10) | hostMessageNotifier.js | Attachment links are signed for a short time. | Accepted: the email only says that there is an attachment. A guest without an account is told to ask the host to send it in another way. |
| P3 (8/10) | messageService.js | Automated messages are stored in another way and send no email. | Not in scope. To decide with the team. |
| P3 (8/10) | emailReplyAddress.js | From the review of #4286: with a space around the configured domain, the address was made but refused when reading it. | Fixed: both functions trim the domain. Test added. |
| P1 (9/10) | hostMessageNotifier.js | Found in review: the guest came from the request. A host could make Domits email any user with their own text. | Fixed: the guest, booking and property come from the stored conversation. With another recipient there is no email. Tests added. |
| P1 (9/10) | messageService.js `resolveHostMessageContext` | The same request could also store a message for somebody who is not the guest. | Fixed: refused with 403, also in #4297. Test added. |
| P1 (8/10) | hostMessageNotifier.js | Also with equal ids, a host can start a conversation with any user id. | Fixed: no email without a booking, unless the guest wrote to this host before. Tests added. |
| P2 (9/10) | hostMessageNotifier.js | Found in review: a host who writes every 45 minutes caused only one email, and a failed email silenced the rest of the hour. | Fixed: an emailed message is marked in its metadata, and only those count. No change in the database. Tests added. |
| P2 (8/10) | hostMessageNotifier.js | Found in review: a failed title lookup dropped the email. | Fixed: the general subject is used. Test added. |
| P2 (8/10) | backend/infrastructure/EmailNotificationService-source/index.mjs | Found in review: the whole SES error was logged, which can contain the address of the guest. | Fixed: only the code and the request id. Test changed. |
| P3 (8/10) | hostMessageNotifier.js | Two messages at the same moment can both be emailed. | Accepted: one extra email is better than none. |

## Before the switch goes on

1. The team agrees on the reply domain and on when a guest gets an email.
2. Step 3, receiving the answers, is merged and works. Until then the email would invite answers that nobody reads.
3. Upload `backend/infrastructure/EmailNotificationService-source/index.mjs` to the `EmailNotificationService` Lambda. **Do this before step 4**: the old version ignores the reply address, so answers would not reach the conversation.
4. Set `EMAIL_REPLY_SECRET` and `EMAIL_REPLY_DOMAIN` on UnifiedMessaging, and then `EMAIL_CHANNEL_ENABLED`.

## Failure modes

| Path | Failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Find the email address | the guest has none | yes | logged as `GUEST_EMAIL_MISSING` | the message is in Domits, no email |
| Find the email address | profile cannot be read or is slow | yes | logged, stops after 3 seconds | the same |
| Make the reply address | secret or domain missing | yes | logged as `EMAIL_REPLY_ADDRESS`, no email | the same |
| Send the email | Amazon SES refuses it | no | the sender logs it, UnifiedMessaging does not know | the same |

## Not in scope

- Receiving the answer (step 3) and the Email label (step 4).
- Always sending an email when the guest last wrote by email. That needs step 3.
