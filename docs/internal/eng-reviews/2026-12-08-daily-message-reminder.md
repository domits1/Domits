# feat(messaging): daily email to hosts about unread guest messages (#2260)

Pull request: to be opened
Issue: #2260 (messaging preferences: "Daily reminder email")
Follows: #4148 and #4193 (the guest message email)
Reviewed commits: the branch feat/daily-message-reminder
Result: no blocking findings

## What changes

```
EventBridge Scheduler 08:00 Europe/Amsterdam
        │ {"source":"domits.unified-messaging","action":"SEND_DAILY_MESSAGE_REMINDERS"}
        ▼
UnifiedMessaging handler ──▶ switch on? ──▶ unread guest messages of the last 24 hours, per conversation
                                                   │ grouped by host, 5 hosts at a time
                                                   ▼
                      "Unanswered message" email on? ▶ channels shown in the inbox ▶ GetUserInfo ▶ EmailNotificationService
```

The setting already exists: "Unanswered message" in the communication preferences (#3171). It is read with the same rule as "New guest message", and the drift test now covers both.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | index.js `handler` | A Lambda timeout is a failed async invoke, and a retry would email hosts twice. | Fixed: the run stops starting new hosts when less than 5 seconds are left and reports `notReached`. The schedule has retries off. Test added. |
| P1 (9/10) | dailyMessageReminder.js `isSwitchedOn` | The Lambda is shared and the setting is on by default. | Fixed: off until `DAILY_MESSAGE_REMINDER_ENABLED` is `true` and the schedule exists. Runbook added. |
| P2 (8/10) | index.js `handler` | Anyone who could reach the action could email every host. | Only a direct invoke can set a top-level `source`. API Gateway events carry it in `body`. Test checks that the public API answers 404. |
| P2 (8/10) | messageRepository.js `findUnreadGuestConversations` | Counting every unread message would remind a host about the same message each day. | Fixed: only the 24 hours before the run count. |
| P3 (7/10) | messageRepository.js `findUnreadGuestConversations` | `unified_message` has no index on `createdAt`, so the query reads the table once a day. | Accepted: once a day and the table is small. Add an index when the log shows a slow run. |
| P3 (7/10) | guestMessageNotifier.js, dailyMessageReminder.js | Both emails used the same inbox and settings links. | Fixed: moved to `hostEmailLinks.js` in a separate refactor commit. |
| P3 (6/10) | dailyMessageReminder.js `remindHost` | A host who only has messages on hidden channels would get an empty email. | Fixed: no email then. Test added. |
| P3 (5/10) | dailyMessageReminder.js | A slow lookup for one host holds up its batch of 5. | Accepted: the time check still ends the run in time. |

## What already exists

- The setting, its page and its tables. The setting reader and the drift test from #4148.
- `HostEmailRepository`, `findHiddenPlatforms`, `isThreadHidden` and `findBookingDetailsForHostBookings`.
- The direct-invoke pattern of `SEND_AUTOMATED_DOMITS_MESSAGE` in the same handler.

## Failure modes

| Path | Failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Find unread conversations | database error | yes (handler catch) | logged, run ends | no reminder that day |
| One host | no email or invoke denied | yes | logged with the host id, others continue | that host gets no reminder |
| Whole run | close to the Lambda timeout | yes | stops, `notReached` in the log | the rest get no reminder that day |
| Schedule | not created | no | runbook step 4 | no reminders |

## Not in scope

- A send time per host. The issue mentions it; one fixed time in Amsterdam is enough to start.
- "SLA risk alerts" and pending booking inquiries from the issue text.
- The "automatic reply" email: Domits has no automatic replies to guest questions yet.
