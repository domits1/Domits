# feat(messaging): an email reply address for each conversation

Pull request: fill in when opened
Scope: Email, SMS and WhatsApp channels (step 1: email)
Reviewed commits: the branch feat/email-reply-address
Result: no blocking findings

## Why

Domits emails are sent from a Gmail address. When a guest answers one, the answer goes to that Gmail inbox and the host never sees it. With an own reply address per conversation, the answer can go into the booking conversation.

## The plan for the email channel

```
host writes in the booking conversation
        │
        ▼
email to the guest, Reply-To: <conversation id>-<signature>@<reply domain>     step 2
        │ guest answers the email
        ▼
Amazon SES receives it ──▶ UnifiedMessaging                                     step 3
        │
        ▼
signature right? ── no ──▶ ignored and logged
        │ yes
        ▼
booking conversation, marked as Email                                           step 4: label
```

This PR is step 1: making and reading the address. Nothing calls it yet.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | emailReplyAddress.js | With only the conversation id in the address, anyone who knows an id could write as that guest. | Fixed: the address has a signature made with a secret. Test added with the signature of another conversation. |
| P2 (9/10) | emailReplyAddress.js | With an empty secret everybody could make a valid signature. | Fixed: no address is made or read without a secret. Tests added. |
| P2 (8/10) | emailReplyAddress.js | Some mail servers change capitals, and the part before the @ can have 64 characters at most. | Fixed: only small letters and digits, 57 characters. Tests added. |
| P2 (7/10) | emailReplyAddress.js | Who has the address, for example from a forwarded email, can write in the conversation. | Open for step 3: also compare the sender with the guest's email, and check the spam and sender results of SES. |
| P3 (6/10) | emailReplyAddress.js | Changing the secret makes the addresses in older emails invalid. | Accepted: those answers are then ignored and logged. |

## To decide before step 2

- The reply domain. Advice: `reply.domits.com`, so nothing changes for `domits.com` itself.
- When the guest gets an email. Advice: always when the guest last wrote by email, otherwise one email per hour while there are unread messages, the same rule as the email to hosts.

## Failure modes

| Path | Failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Make the address | no secret or domain | yes | an error with `EMAIL_REPLY_ADDRESS` | nothing yet, the caller handles it in step 2 |
| Read the address | changed, forged or not ours | yes | no conversation | nothing yet, the caller logs it in step 3 |

## Not in scope

- Sending and receiving email: steps 2 and 3.
- Connecting a host's own Gmail or Outlook. That needs a review by Google and Microsoft, and it would read more than the guest messages.
