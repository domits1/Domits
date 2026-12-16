# feat(messaging): receive guest emails from Amazon SES

Pull request: #4295
Scope: Email, SMS and WhatsApp channels (email, step 3, part 2)
Builds on: #4293 (step 3, part 1)
Reviewed commits: the branch feat/email-receive-ses
Result: no blocking findings. Off until `EMAIL_CHANNEL_ENABLED` is `true`.

## What happens

```
Amazon SES ──▶ saves the raw email in S3
     │
     ▼
UnifiedMessaging ──▶ switch off? ──▶ stop
     │
     ▼
reads the email from S3 ──▶ postal-mime ──▶ GuestEmailReplyService (part 1)
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | backend/package.json | All Lambdas share one package list. Merging deploys every Lambda again. | Accepted: no Lambda code changes by it. Tell the team to wait about 15 minutes. |
| P2 (9/10) | receivedEmail.js | An email with two senders: SES can check one, and the package reads the first. | Fixed: with more than one sender there is no known sender, so the email is refused. Test added. |
| P2 (9/10) | receivedEmail.js | Some email programs send only HTML. The answer would be empty and ignored. | Fixed: the HTML is turned into text. Test added. |
| P2 (8/10) | receivedEmail.js, guestEmailReplyService.js | Everyone can send an email to us. A very long one could keep the Lambda busy, or be refused by the database. | Fixed: at most 100,000 characters of HTML are read, and 10,000 characters are stored. Tests added. |
| P2 (8/10) | index.js | A request to the public API could look like an email event. | Fixed: an event with an HTTP method is never an email. Test added. |
| P3 (7/10) | receivedEmailRepository.js | An email can be 40 MB, and the memory of the Lambda is not known from the code. | Accepted: check the memory in the logs during the test in the runbook. |
| P1 (9/10) | receivedEmail.js | From the review of #4293: the sender has to be verified, so the service also needs the SPF and DKIM results and the return path. | Fixed: they are passed on. Tests changed. |
| P2 (9/10) | receivedEmail.js | An iPhone sends a photo as `inline`, and we left out every inline image. An answer with only a photo was ignored, so the host saw nothing. | Fixed: only images that belong to the HTML (`multipart/related`) are left out. Test added. |

## New package: postal-mime 4.2.1

- Why: emails have many formats and encodings. Writing this ourselves is more code and more risk.
- No other dependencies, licence MIT-0, about 1.3 MB, no install scripts.
- Only its own entry is added to `package-lock.json`.
- Alternative: mailparser, with nine dependencies.

## Failure modes

| Path | Failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Read from S3 | no access, or not found | yes | logged with a code, AWS tries two more times | the message comes later, or not at all. The email stays in the bucket for 30 days |
| Read the email | strange format | partly | the same | the same |

## Not in scope

- The AWS setup. The steps are in `docs/internal/tools/email_channel_runbook.md`, nothing is set up yet.
- Saving attachments, and the Email label.
