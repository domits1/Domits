# feat(messaging): put a guest's email answer in the booking conversation

Pull request: #4293
Scope: Email, SMS and WhatsApp channels (email, step 3, part 1)
Builds on: #4289
Reviewed commits: the branch feat/email-guest-reply
Result: no blocking findings for merging. One gap to close before the switch goes on, see below.

## What happens

```
received email
        │
        ▼
automatic answer, spam, virus or a sender that is not verified? ── yes ──▶ ignored and logged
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
| P1 (9/10) | guestEmailReplyService.js | Who gets a forwarded email also has the reply address, and could write as the guest. Kept open in #4286. | Fixed: the sender has to be the email address of the guest, and SES has to verify the sender, see the next line. Tests added. |
| P1 (9/10) | guestEmailReplyService.js | Found in review: only DMARC `FAIL` was refused. With `GRAY` (the domain has no DMARC) the sender could still be forged. | Fixed: DMARC has to be `PASS`. With `GRAY`, DKIM has to pass (SES only gives `PASS` when its domain is the domain of the sender), or SPF has to pass for the same domain. Everything else is refused. Tests added. |
| P2 (8/10) | guestEmailReplyService.js | Found in review: the stored text had no maximum. | Fixed: 10,000 characters and 10 names of attachments. Tests added. |
| P3 (9/10) | ingestionService.js | Question in review: is the host told twice? | No: `storeMessages` only stores. `tellHost` is the only place that tells the host. |
| P1 (8/10) | guestEmailReplyService.js | An automatic answer can start an endless loop of emails. | Fixed: automatic answers are ignored. Test added. |
| P2 (9/10) | guestEmailReplyService.js | AWS can deliver the same email more than once. | Fixed: the id from SES is stored, and the host is told only once. Test added. |
| P2 (9/10) | messageService.js `cameInFromWhatsApp` | Every guest message from outside Domits counted as WhatsApp. After an email, a retry would fail with a text about WhatsApp. | Fixed: it looks at the channel. Test added. |
| P2 (8/10) | guestEmailReplyService.js | A guest who answers from another address gets no sign that the host does not see it. | **Critical gap.** It is tested and logged, but the guest sees nothing. Close it before the switch goes on, for example with an automatic email back. Never send that to automatic or unverified senders, to avoid loops and emails to the wrong people. |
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
