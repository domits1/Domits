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
guest has an account and an older unread message from the last hour? ── yes ──▶ no email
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
| P1 (9/10) | EmailNotificationService-source/index.mjs | The deploy workflow only deploys `backend/functions`, so this file is uploaded by hand. With the old version live, the reply address is ignored and answers still go to the Gmail inbox. | Upload it before the switch goes on, see the steps below. |
| P2 (9/10) | hostMessageNotifier.js | Guests of website bookings have no account, so they cannot open Domits to read a message that was skipped. | Fixed: they get an email for every message. Test added. |
| P2 (8/10) | hostMessageNotifier.js | A slow or failed email could fail the host's message. | Fixed: 3 seconds at most, errors are only logged, without the email address. Tests added. |
| P2 (8/10) | messageService.js | A reply on WhatsApp or a booking platform would reach the guest twice. | Fixed: no email for those. Tests added. |
| P3 (8/10) | hostMessageNotifier.js | Attachment links are signed for a short time. | Accepted: the email only says that there is an attachment. A guest without an account cannot open it yet. |
| P3 (8/10) | messageService.js | Automated messages are stored in another way and send no email. | Not in scope. To decide with the team. |
| P3 (8/10) | emailReplyAddress.js | From the review of #4286: with a space around the configured domain, the address was made but refused when reading it. | Fixed: both functions trim the domain. Test added. |

## Before the switch goes on

1. The team agrees on the reply domain and on when a guest gets an email.
2. Step 3, receiving the answers, is merged and works. Until then the email would invite answers that nobody reads.
3. Upload `EmailNotificationService-source/index.mjs` to the `EmailNotificationService` Lambda.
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
