# fix(messaging): read at most 10 guest profiles at the same time

Pull request: fill in when opened
Scope: Email, SMS and WhatsApp channels (before the WhatsApp switch goes on)
Follows: #4251, where the reviewers asked for this limit
Reviewed commits: the branch feat/whatsapp-lookup-limits
Result: no blocking findings

## What changes

One WhatsApp message can compare up to 50 guest profiles, and every read is a call to the GetUserInfo Lambda. They all started at the same time. Now they are read 10 at a time.

```
up to 50 guests ──▶ read 10 ──▶ one failed? ── yes ──▶ no match, stop reading
                       ▲              │ no
                       └── next 10 ◀──┘        ──▶ all read: compare the numbers
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (8/10) | whatsappGuestMatcher.js `readProfilePhones` | A match found in the first 10 profiles could be wrong, because a later guest can have the same number. | Covered: every profile is read before the numbers are compared. Test added with the match in the last group. |
| P3 (8/10) | whatsappGuestMatcher.js `readProfilePhones` | Reading on after a failed lookup is wasted, because the result is no match. | Fixed: it stops after the group with the failure. Test added. |
| P3 (7/10) | whatsappGuestMatcher.js `readProfilePhones` | A host with 50 guests now waits for 5 groups instead of 1. | Accepted: the webhook takes a little longer for those hosts. When WhatsApp sends the message again, it is not stored twice (#4251). |

## Failure modes

| Path | Failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Read a group of profiles | GetUserInfo error | yes | logged with the reason, no match | the message in a separate WhatsApp thread |

## Not in scope

- The index on `platformMessageId`: a separate PR, because it changes the database.
- Remembering profile phones between messages.
