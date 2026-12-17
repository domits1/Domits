# #2600 EmailNotificationService: HTML part, sender name and reply-to

Branch: `2600-email-sender-name`, base `acceptance`, PR #4302. Reviewed: the change before its commit (2026-12-10), a read-only check of the live Lambda, its logs and its callers (2026-12-15), and the merge of acceptance after the source moved to `backend/infrastructure/EmailNotificationService-source/` (d6bea3cf0). Result: no blocking findings.

## Why

The live `EmailNotificationService` Lambda was last changed on 25 April 2025 (CodeSha256 `2iViW76j7/dJaBCR8tIKKTIVFVQ5ScP3DY18NIVCFgU=`, nodejs22.x, no environment variables). It reads only `toEmail`, `subject` and `body` and sends plain text from one fixed address. It ignores `htmlBody` (#90, on acceptance since 22 October but never deployed), `senderName` and `replyTo`, so the Elite guest emails and the review invitations go out as plain text from the bare address. A guest request email on 2026-12-15 showed it; its invocation logged no error.

## What changes for every caller

- UTF-8 on the subject, the text and the HTML part.
- The HTML part when `htmlBody` is a non-empty string; a `htmlBody` that is not a string answers 400 (from #90).
- `senderName`: control characters (CR and LF included) become spaces, spaces collapse, at most 64 characters, cut on whole characters. An ASCII name is quoted with `"` and `\` escaped; another name becomes RFC 2047 UTF-8 encoded words of at most 45 bytes (72 characters, under the limit of 75), split between characters. An empty name falls back to the bare address.
- `replyTo`: used only when the whole trimmed value is one plain address; anything else is ignored and the email still goes out.
- A failed send answers a generic 500; the error stays in the log.

## Callers

11 calls in 10 files across 6 Lambdas: General-Bookings (`financeNotificationService.js`, `sendBookingRequestEmails.js`, `sendEmail.js` twice, `siteCheckoutEmails.js`), PropertyHandler (`listingReviewNotifier.js`), ReviewSystem (`reviewNotificationRepository.js`), UnifiedMessaging (`hostEmailRepository.js`), host-team (`emailService.js`) and property-tasks (`taskEscalationService.js`, `taskNotificationService.js`). Only the Elite guest emails (`guestEmails.js`, through the request and checkout senders) and the review invitations (`reviewRequestNotifier.js`) send `htmlBody`, always as a string. Only the guest emails send `senderName` and `replyTo`. No caller reads the `error` field of the answer; the callers that check use `FunctionError`. No caller breaks.

## Header injection

The sender name cannot carry a line break or an unescaped quote, and an encoded word never splits a UTF-8 sequence. The reply-to must match the address pattern in full, so a line break, a second address, a control character or a non-ASCII address is ignored. Tests in `emailNotificationService.test.js`: a line break, quotes and a backslash or only spaces in the name; accents and an emoji at the length limit as encoded words of at most 75 characters; a reply-to without an address, with two addresses, a header break, a control character or an accent.

## Deploy

CI does not deploy this Lambda. `deploy.yml` runs on a push to `acceptance` or `main` that touches `backend/**`, but only packages folders under `backend/functions/*/`; `backend/infrastructure/` is never packaged. `test.yml` runs the backend Jest suites and checks `metadata.json` and that the named Lambda exists only for changed folders under `backend/functions/`. One side effect: `deploy.yml` also redeploys a function when `backend/test/<Name>/` changes, so merging this PR redeploys ReviewSystem with acceptance's ReviewSystem code, which this PR does not change (the move in d6bea3cf0 did the same).

After the merge, by hand (`backend/infrastructure/review-requests/README.md`: Puok owns this deploy or hands it off):

```
back up live zip (check CodeSha256 2iViW76j7...) ▶ zip index.mjs from acceptance
  ▶ temporary copy (domits-admin, iam:PassRole) ▶ one test email to Karim: HTML, sender name, reply-to ▶ delete copy
  ▶ update-function-code ▶ wait function-updated ▶ same test ▶ CloudWatch ▶ record environment, CodeSha256, result
rollback ▶ update-function-code with the backed-up zip ▶ CodeSha256 is 2iViW76j7... again
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P4 (6/10) | index.mjs, `replyToFor` | An invalid reply-to is ignored without a log line, so replies go to the bare address | Accepted: host addresses come from Cognito, and a log line would carry the address |
| Note | #4289 (open) | It also adds `replyTo` (only trimmed, 400 when not a string) and logs only the error code and request id. Git conflicts only on the line that reads the body; it merges both `ReplyToAddresses` spreads without a conflict | Whoever merges second keeps one validated spread, the log change and #4289's version of the log test. Checked with a simulated merge: while both spreads stay, the five "sends without reply-to" tests here fail |

## Not in scope

- Sending from the Gmail address through SES (DMARC alignment) is as before.
- Older review records still name the old source path; they describe their own moment.
