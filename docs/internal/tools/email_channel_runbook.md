# Runbook: email channel (guest answers by email)

Status: not set up yet. Everything is off until `EMAIL_CHANNEL_ENABLED` is `true` on UnifiedMessaging.

```
guest answers ──▶ reply.domits.com ──▶ Amazon SES ──▶ 1. saved in S3
                                                  └──▶ 2. UnifiedMessaging ──▶ booking conversation
```

All steps are in region `eu-north-1`, in the AWS console. Replace `<...>` with the real values.

## Before you start

- The team agreed on the domain `reply.domits.com`.
- The steps 1 to 3 of the email channel are merged and deployed.
- The gap in `docs/internal/eng-reviews/2026-12-15-email-guest-reply.md` is closed: a guest who answers from another email address has to get a sign.
- UnifiedMessaging runs on Node.js 20 or higher. The package that reads the emails needs it.
- SES, Email receiving: look whether there already is an **active** rule set. Only one can be active. If there is one, add the rule of step 4 to it, and do not make a new one active.

## Set up

1. **Domain.** SES, Identities: create a domain identity for `reply.domits.com` and add the DNS records that SES shows in Route 53. Wait until it is verified. Then add one more record:
   - name `reply.domits.com`, type `MX`, value `10 inbound-smtp.eu-north-1.amazonaws.com`
   - Do not add or change anything on `domits.com` itself.
2. **Bucket.** Create a private S3 bucket. Block all public access. Add a lifecycle rule that deletes objects after 30 days, because they are emails of guests. Add this bucket policy:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Sid": "AllowSESPuts",
         "Effect": "Allow",
         "Principal": { "Service": "ses.amazonaws.com" },
         "Action": "s3:PutObject",
         "Resource": "arn:aws:s3:::<bucket>/inbound/*",
         "Condition": {
           "StringEquals": {
             "AWS:SourceAccount": "<account id>",
             "AWS:SourceArn": "arn:aws:ses:eu-north-1:<account id>:receipt-rule-set/<rule set>:receipt-rule/<rule>"
           }
         }
       }
     ]
   }
   ```

3. **Read access.** Add `s3:GetObject` on `arn:aws:s3:::<bucket>/inbound/*` to the role of UnifiedMessaging.
4. **Rule.** SES, Email receiving: create a rule.
   - Recipient condition: `reply.domits.com`
   - Spam and virus scanning: **on**. Without it, spam and viruses are not refused.
   - Action 1: Deliver to S3 bucket, prefix `inbound/`. Leave **Message encryption off**: with it on, UnifiedMessaging cannot read the emails.
   - Action 2: Invoke Lambda function UnifiedMessaging, invocation type **Event**. Let the console add the permission.
   - The order matters: S3 first, then Lambda.
5. **Sender.** Upload `backend/infrastructure/EmailNotificationService-source/index.mjs` to the Lambda EmailNotificationService. It is not in the deploy workflow.
6. **Settings** on UnifiedMessaging. Keep the settings that are already there.
   - `EMAIL_REPLY_DOMAIN` = `reply.domits.com`
   - `EMAIL_REPLY_SECRET` = a new random value of at least 32 characters. Do not share it. Changing it later makes the addresses in older emails invalid.
   - `EMAIL_INBOUND_BUCKET` = the bucket
   - `EMAIL_INBOUND_PREFIX` = `inbound/`

## Turn on and test

1. Set `EMAIL_CHANNEL_ENABLED` to `true`. This is for all hosts at once, so do it at a quiet moment.
2. Use a test booking with your own email address as the guest. Send a message as the host.
3. Answer the email. The answer has to be in the booking conversation, without the earlier email below it.
4. Answer again from another email address. It must not be in the conversation.

## When an answer does not arrive

Look in the logs of UnifiedMessaging:

| Log | Meaning |
|---|---|
| `GUEST_EMAIL_IGNORED` | refused, `reason` says why |
| `GUEST_EMAIL_IGNORED` with `SENDER_NOT_VERIFIED` | the email provider of the guest does not prove who sent the email (DMARC, DKIM or SPF). The host does not see it |
| `GUEST_EMAIL_FAILED` with `NoSuchKey` | prefix in step 4 and step 6 are not the same |
| `GUEST_EMAIL_FAILED` with `AccessDenied` | step 3 is missing |
| `GUEST_EMAIL_FAILED` with `EMAIL_INBOUND_BUCKET_MISSING` | step 6 is missing |
| nothing | SES did not call the Lambda. Look in the bucket: with no email there, check the MX record and whether the rule set is active |

AWS tries a failed email two more times. After that, the email is only in the bucket.

## Turn off

Set `EMAIL_CHANNEL_ENABLED` to `false`. Guests get no emails with a reply address anymore. Answers that still come in stay in the bucket for 30 days, and are not shown to the host.
