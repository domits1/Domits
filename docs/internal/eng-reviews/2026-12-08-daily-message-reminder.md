# feat(messaging): daily email to hosts about unread guest messages (#2260)

Pull request: #4205
Issue: #2260 (messaging preferences: "Daily reminder email")
Follows: #4148 and #4193 (the guest message email)
Reviewed commits: the branch feat/daily-message-reminder
Result: no blocking findings (updated after the review on #4205)

## What changes

```
EventBridge Scheduler 08:00 Europe/Amsterdam
        │ {"source":"domits.unified-messaging","action":"SEND_DAILY_MESSAGE_REMINDERS"}
        ▼
UnifiedMessaging handler ──▶ controller ──▶ switch on? ──▶ unread guest messages of yesterday (Amsterdam), per conversation
                                                   │ grouped by host, 5 hosts at a time, 10 seconds per host
                                                   ▼
                      "Unanswered message" email on? ▶ channels shown in the inbox ▶ GetUserInfo ▶ EmailNotificationService
```

The setting already exists: "Unanswered message" in the communication preferences (#3171). It is read with the same rule as "New guest message", and the drift test now covers both.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | index.js `handler` | A Lambda timeout is a failed async invoke, and Lambda retries it twice, so hosts would be emailed twice. | Fixed: 10 seconds per host, and the run stops starting new hosts when less than 15 seconds are left, so it always ends before the timeout. The Lambda retry setting stays as it is, because other async invokes use it. Tests added. |
| P1 (9/10) | dailyMessageReminder.js `isSwitchedOn` | The Lambda is shared and the setting is on by default. | Fixed: off until `DAILY_MESSAGE_REMINDER_ENABLED` is `true` and the schedule exists. Runbook added. |
| P2 (8/10) | index.js `handler` | Anyone who could reach the action could email every host. | Only a direct invoke can set a top-level `source`. API Gateway events carry it in `body`. Test checks that the public API answers 404. |
| P2 (8/10) | messageRepository.js `findUnreadGuestConversations` | Counting every unread message would remind a host about the same message each day. | Fixed: only yesterday counts. |
| P2 (8/10) | dailyMessageReminder.js `run` | A window of 24 hours misses an hour on the day the clocks go back and counts one twice when they go forward. | Fixed: yesterday from midnight to midnight in Amsterdam (`util/amsterdamDay.js`). Tests for both days. |
| P3 (8/10) | index.js `handler` | The handler went over the Sonar complexity limit, and called the business class directly. | Fixed: a controller, like the automated message action. Test for a run that cannot start. |
| P3 (7/10) | dailyMessageReminder.js `buildEmail` | The subject said "unanswered" while the query and the body are about unread messages. | Fixed: "You have unread guest messages". |
| P3 (7/10) | messageRepository.js `findUnreadGuestConversations` | `unified_message` has no index on `createdAt`, so the query reads the table once a day. | Accepted: once a day and the table is small. Add an index when the log shows a slow run. |
| P3 (7/10) | guestMessageNotifier.js, dailyMessageReminder.js | Both emails used the same inbox and settings links. | Fixed: moved to `hostEmailLinks.js` in a separate refactor commit. |
| P3 (6/10) | dailyMessageReminder.js `remindHost` | A host who only has messages on hidden channels would get an empty email. | Fixed: no email then. Test added. |
| P3 (5/10) | dailyMessageReminder.js | A slow lookup for one host holds up its batch of 5. | Limited to 10 seconds per host. |
| P3 (5/10) | log `emailed` | Counts emails handed to `EmailNotificationService`, not delivered ones. | Accepted, written in the runbook. |

## What already exists

- The setting, its page and its tables. The setting reader and the drift test from #4148.
- `HostEmailRepository`, `findHiddenPlatforms`, `isThreadHidden` and `findBookingDetailsForHostBookings`.
- The direct-invoke pattern of `SEND_AUTOMATED_DOMITS_MESSAGE` in the same handler.

## Failure modes

| Path | Failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Find unread conversations | database error | yes (controller) | logged, run ends | no reminder that day |
| One host | no email or invoke denied | yes | logged with the host id, others continue | that host gets no reminder |
| One host | lookups take more than 10 seconds | yes | `TIMED_OUT` logged with the host id, others continue | that host gets no reminder |
| Whole run | close to the Lambda timeout | yes | stops, `notReached` in the log | the rest get no reminder that day |
| Schedule | not created | no | runbook step 4 | no reminders |

## Not in scope

- A send time per host. The issue mentions it; one fixed time in Amsterdam is enough to start.
- "SLA risk alerts" and pending booking inquiries from the issue text.
- The "automatic reply" email: Domits has no automatic replies to guest questions yet.
