# feat(messaging): put a guest's email answer in the booking conversation

Pull request: fill in when opened
Scope: Email, SMS and WhatsApp channels (email, step 3, part 1)
Builds on: #4289
Reviewed commits: the branch feat/email-guest-reply
Result: no blocking findings for merging. One gap to close before the switch goes on, see below.

## What happens

```
received email
        │
        ▼
automatic answer, spam, virus or forged sender? ── yes ──▶ ignored and logged
        │ no
        ▼
reply address with a right signature, of a Domits conversation? ── no ──▶ ignored and logged
        │ yes
        ▼
sent from the guest's own email address? ── no ──▶ ignored and logged
        │ yes
        ▼
only the new text, without the earlier email
        │
        ▼
message of the guest in the booking conversation ──▶ open inbox, and the email to the host
```

Nothing calls the service yet. Part 2 connects it to Amazon SES.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | guestEmailReplyService.js | Who gets a forwarded email also has the reply address, and could write as the guest. Kept open in #4286. | Fixed: the sender has to be the email address of the guest, and SES must not mark the sender as forged. Tests added. |
| P1 (8/10) | guestEmailReplyService.js | An automatic answer can start an endless loop of emails. | Fixed: automatic answers are ignored. Test added. |
| P2 (9/10) | guestEmailReplyService.js | AWS can deliver the same email more than once. | Fixed: the id from SES is stored, and the host is told only once. Test added. |
| P2 (9/10) | messageService.js `cameInFromWhatsApp` | Every guest message from outside Domits counted as WhatsApp. After an email, a retry would fail with a text about WhatsApp. | Fixed: it looks at the channel. Test added. |
| P2 (8/10) | guestEmailReplyService.js | A guest who answers from another address gets no sign that the host does not see it. | **Critical gap.** It is tested and logged, but the guest sees nothing. Close it before the switch goes on, for example with an automatic email back. |
| P3 (7/10) | emailReplyText.js | Email programs quote in different ways. | Accepted: tested with the layouts of Gmail, Apple Mail and Outlook. With another layout the host can see a piece of the earlier email. No text of the guest above the line is removed, except a last paragraph that looks like the line about the sender. |
| P3 (7/10) | guestEmailReplyService.js | Attachments are not stored. | Accepted for now: the message names them, so the host knows to ask. |

## Failure modes

| Path | Failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Check the email | refused | yes | logged with the reason, without personal data | nothing, see the gap above |
| Store the message | database fails | yes | throws, so AWS can try again | the message comes later |
| Update the open inbox | fails | yes | logged, the host still gets the email | the message after a reload |

## Not in scope

- Reading the email from SES and S3 (part 2).
- The Email label and always answering by email when the guest last wrote by email (step 4).
