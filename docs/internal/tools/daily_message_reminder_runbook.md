# Daily message reminder

Emails each host once a day when guest messages from yesterday are still unread (#2260). The code is in `UnifiedMessaging/business/dailyMessageReminder.js`.

## When a host gets an email

- A guest message to the host arrived yesterday, from midnight to midnight in Amsterdam, and is still unread. Every day is counted once, also the days the clocks change, so a message is in one reminder at most.
- The host has email on for "Unanswered message" in the communication preferences. With nothing saved, it is on.
- The conversation is on a channel the host shows in the inbox (Messages, Preferences). If every conversation is hidden, no email is sent.

The email has the number of unread messages and conversations and a link to the inbox. It does not contain guest names or text.

## Why it starts off

`acceptance` and `main` share the Lambda. Nothing is sent until `DAILY_MESSAGE_REMINDER_ENABLED` is exactly `true` and the schedule exists.

## Turning it on

1. In IAM, check that the role of the UnifiedMessaging Lambda may invoke `GetUserInfo` and `EmailNotificationService` (`lambda:InvokeFunction`). This is the same step as for the guest message email.
2. In the Lambda console, set the timeout of UnifiedMessaging to at least 60 seconds. API Gateway still stops normal requests after 29 seconds, so the routes do not change. The reminder gives up on one host after 10 seconds and stops starting new hosts when less than 15 seconds are left, so the run always ends before the timeout. Keep the asynchronous retry setting of the Lambda as it is: other async invokes of UnifiedMessaging rely on it.
3. Under Configuration, Environment variables, add `DAILY_MESSAGE_REMINDER_ENABLED` with the value `true`. Keep the other variables.
4. In EventBridge Scheduler, create a schedule:
   - Name: `UnifiedMessaging-DailyMessageReminder`
   - Recurring, cron `0 8 * * ? *`, time zone `Europe/Amsterdam`, flexible time window off
   - Target: AWS Lambda Invoke, function `UnifiedMessaging`
   - Payload: `{"source":"domits.unified-messaging","action":"SEND_DAILY_MESSAGE_REMINDERS"}`
   - Retry policy: off (0 retries)
   - Let the console create the execution role
5. The next morning, search the UnifiedMessaging log in CloudWatch for `DAILY_MESSAGE_REMINDER_DONE`. It shows `hosts`, `emailed`, `failed` and `notReached`. `emailed` counts the emails handed to `EmailNotificationService`; whether they were delivered is in the log of that Lambda.

Running the payload as a test event in the Lambda console sends the real reminder to every host with unread messages. Only do that when those emails are fine to send.

## Reading the log

- `DAILY_MESSAGE_REMINDER_FAILED` with a `hostId`: one host got no email. The `code` says why. `AccessDeniedException` means step 1 is missing, `HOST_EMAIL_MISSING` means the account has no email.
- `DAILY_MESSAGE_REMINDER_TIMED_OUT` with a `hostId`: the lookups for that host took more than 10 seconds. The other hosts go on.
- `DAILY_MESSAGE_REMINDER_FAILED` without a `hostId`: the run could not start, for example because the database could not be read.
- `notReached` above 0: the run stopped before the timeout. Those hosts get no reminder that day. Raise the timeout from step 2.

## Turning it off

Disable the schedule, or remove the variable or set it to `false`. Messages are not affected.

## Status

Off. Fill in the date it was turned on.
