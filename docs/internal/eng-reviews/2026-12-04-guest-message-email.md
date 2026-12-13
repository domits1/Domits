# feat(messaging): email the host when a guest sends a Domits message (#2260)

Pull request: to be opened
Issue: #2260 (messaging preferences: "Email me when a guest sends a message")
Reviewed commits: the branch feat/guest-message-email
Result: no blocking findings

## What changes

```
guest ──▶ POST /send ──▶ message saved ──▶ switch on? ──▶ older unread message in the last hour? ──▶ setting on?
                                             │ no              │ yes                                  │ no
                                             ▼                 ▼                                      ▼
                                          nothing           nothing                                nothing
setting on ──▶ GetUserInfo (email) + property title ──▶ EmailNotificationService
```

The setting already exists: "New guest message" in the communication preferences (#3171). Nothing used it yet.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | guestMessageNotifier.js `isSwitchedOn` | The Lambda is shared and the setting is on by default. A merge would start emailing every host at once, without a test. | Fixed: off until `GUEST_MESSAGE_EMAIL_ENABLED` is `true`. Runbook added. |
| P2 (9/10) | .shared/integrations/ORM/util/database/Tables.js | UnifiedMessaging uses its own table list. Without both preference tables every read would fail, as happened in #4119. | Fixed: both are in the list and in the guard test. |
| P2 (8/10) | guestMessageNotifier.js `buildEmail` | With the guest's text in the email, anyone who can message a host could send links in an email from Domits. | Fixed: the email only has the property name and fixed links. |
| P2 (8/10) | guestMessageNotifier.js `notify` | A slow or failed lookup would hold up or fail a message that is already saved, and the guest would send it twice. | Fixed: at most 3 seconds, and a failure is only logged. Tests added. |
| P2 (8/10) | guestMessageEmailSetting.js | The rule for reading the setting also exists in the communication-preferences Lambda. Lambdas are packaged separately, so it cannot be imported. | Accepted, with a test that compares both for every saved form. The test fails when one changes. |
| P3 (7/10) | messageRepository.js `hasOlderUnreadMessage` | Counting unread messages would give no email when two messages arrive together, because both would see two. | Fixed: only the oldest unread message sends the email. |
| P3 (6/10) | messageRepository.js `hasOlderUnreadMessage` | While host and guest are chatting, every message the host has already read is followed by a new email. | Accepted: missing a guest is worse. To look at again when hosts use it. |
| P3 (6/10) | guestMessageNotifier.js `notify` | When the setting cannot be read, no email is sent. | Accepted: an email against the host's choice is worse. It is logged. |
| P3 (5/10) | IAM | It was not checked whether the role of UnifiedMessaging may invoke `GetUserInfo` and `EmailNotificationService`. | Step 1 of the runbook. Without it, the log says `AccessDeniedException` and messages still work. |

## What already exists

- The setting, its page and its tables. `GetUserInfo` and `EmailNotificationService`, used the same way by tasks, reviews and bookings.

## Failure modes

| Path | Failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Read the setting | database error | yes | logged | the guest sees the message as sent, the host gets no email |
| Read the address | GetUserInfo fails or has no email | yes | logged | the same |
| Any step | takes too long | yes | stops after 3 seconds, logged | the same |
| Deliver the email | EmailNotificationService fails after it accepted the call | no | in the log of that Lambda | the host gets no email |

## Not in scope

- Messages from Channex and WhatsApp, and skipping channels the host hides in the inbox. They come in the next pull request.
- SMS, in-app notifications, the daily reminder and "Unanswered message".
- Team members of the host. The setting belongs to the host account.
- Two tests in `ChannelManagement/tests/listingDistributionRepository.test.js` fail locally. They also fail on acceptance without this change.
