# feat(messaging-preferences): a choice per booking platform (#2260)

Pull request: to be opened (backend only; the page is #4129)
Issue: #2260 (messaging preferences: a host chooses which channels show in the Unified Inbox)
Reviewed commits: the branch feat/messaging-preferences-per-platform
Result: no blocking findings

## What changes

Booking.com, Airbnb, Vrbo and Expedia shared one saved choice, CHANNEX. Each now has its own: BOOKING_COM, AIRBNB, VRBO and EXPEDIA. They are rows in the same table, so there is no migration.

```
thread CHANNEX ──▶ linked booking ──▶ booking_source ──▶ BOOKING_COM | AIRBNB | VRBO | EXPEDIA
                                                    └──▶ unknown: hidden only when all four are off

choice for a platform: its own row ──▶ else the CHANNEX row ──▶ else on
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (8/10) | inboxPlatforms.js `findHiddenPlatforms` | A host who already switched CHANNEX off would see those threads again, and the page in #4129, which still saves CHANNEX, would stop working. | Fixed: a platform without its own row follows the CHANNEX row. Tests added. |
| P2 (8/10) | inboxPlatforms.js `isThreadHidden` | A Channex thread without a booking, or from a platform without a card (Hostelworld is in the Channex docs), has no switch of its own. | Fixed: it is hidden only when all four platforms are off, so no guest is missed. Tests added. |
| P3 (7/10) | inboxPlatforms.js `bookingPlatformOf` | The Channex docs write the same platform as "BookingCom" and "Booking.com". | Fixed: upper case, spaces and dots are ignored. Tests added. |
| P3 (6/10) | messageService.js `getThreads` | The booking details are now read before the filter, so also for threads that end up hidden. | Accepted: it is still one lookup per request, in chunks of 100. |
| P3 (5/10) | inboxPlatforms.js `findHiddenPlatforms` | Once a platform has its own row, saving CHANNEX no longer changes it. An old open tab of the #4129 page could show this. | Accepted: rows per platform exist only after the page saves them. CHANNEX can leave the API after that. |
| P3 (5/10) | inboxPlatforms.js `PLATFORM_BY_SOURCE` | "Vrbo" as a booking source comes from our own channel code; no Vrbo booking was seen. Another spelling would count as unknown and stay visible. | Accepted: to check with the first Vrbo booking. |

## What already exists

- `booking_source` is stored on imported Channex bookings, and `GET /threads` already reads it for the label.
- The preference table, its unique index on host and platform, and the API route.

## Failure modes

| Path | Failure | Test | Handling | What the host sees |
|---|---|---|---|---|
| Preferences cannot be read | database error | yes, existing | warning in the log | every channel |
| Booking details cannot be read | database error | no | none, the same as before this change | the inbox error |
| Booking source is missing or unknown | old or other platform | yes | treated as unknown | the thread, unless all four are off |

## Not in scope

- The switches on the page. They come in the next pull request, after #4129 is merged and this backend is deployed.
- Removing CHANNEX from the API. The page in #4129 uses it.
