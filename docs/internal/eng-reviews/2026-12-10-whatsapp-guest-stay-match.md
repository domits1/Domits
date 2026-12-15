# feat(messaging): find the guest's stay from a WhatsApp number

Pull request: #4241
Scope: Email, SMS and WhatsApp channels (step 1: WhatsApp)
Reviewed commits: the branch feat/whatsapp-guest-booking-match
Result: no blocking findings

## What changes

Today every WhatsApp number gets its own chat, with the phone number as the guest. This PR adds the first step to put those messages in the guest's own booking chat: given the host and the WhatsApp number, find the stay of the guest with a Domits account who has that number on their profile. Nothing calls it yet. The next PR saves the message in that chat.

```
WhatsApp number ──▶ international digits ──▶ host's stays (not cancelled, ended at most 14 days ago, max 50)
                                                   │
                         phone on the profile ◀────┘ (GetUserInfo, once per guest)
                                                   ▼
                          exactly one guest matches? ── no ──▶ null (stays a separate WhatsApp chat)
                                                   │ yes
                                                   ▼
                 stay in progress ▶ else next stay ▶ else latest ended stay
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (8/10) | guestPhoneRepository.js `getGuestPhone` | Profile phone numbers are not verified at sign-up. A typo could match another person's WhatsApp to this guest's chat. | Accepted for now: only this host's current stays are searched and exactly one guest must match. Domits has no phone verification yet, so requiring `phone_number_verified` would match nobody. To decide before the switch goes on (runbook of #4251). |
| P2 (8/10) | whatsappGuestMatcher.js `findStay` | Guests of booking requests from a host's own site have no Domits account. A booking chat for them would show "Unknown" in the inbox. | Fixed: only the phone on a Domits profile is compared, so those guests keep their separate WhatsApp chat, which shows their number. |
| P3 (7/10) | whatsappGuestMatcher.js `readProfilePhones` | One GetUserInfo call per guest, for every WhatsApp message. | Accepted: at most 50 stays, run in parallel. The next PR can keep the found stay on the WhatsApp thread so the lookup runs once per number. |
| P2 (9/10) | whatsappGuestMatcher.js `readProfilePhones` | A profile that cannot be read could hide a second guest with the same number, so the wrong guest looks unique, and a retry can answer differently (review). | Fixed: no match when any lookup fails, logged as `WHATSAPP_GUEST_MATCH_LOOKUP_FAILED`. Test added. |
| P2 (9/10) | whatsappGuestMatcher.js `findStay` | The 50 limit was applied before the phone is compared, so a second guest with the same number in row 51 was never seen (review). | Fixed: 51 rows are read, and no match when there are more than 50, logged as `WHATSAPP_GUEST_MATCH_TOO_MANY_STAYS`. Test added. |
| P3 (8/10) | whatsappGuestMatcher.js `pickStay` | A checked-out stay counted as in progress until its planned departure, and with overlapping ended stays the last one by arrival was picked (review). | Fixed: a stay ends at `checked_out_at` when set, and the ended stay with the latest end is picked. Tests added. |
| P3 (8/10) | whatsappGuestMatcher.js `findStay` | The stay was picked by the time the webhook arrived, so a late message could land in the next booking (review of #4251). | Fixed: the caller can pass `sentAt`, the time on the message. Test added. |
| P3 (8/10) | bookingRepository.js `findStaysForHost` | "Canceled" and "Expired" stays were still searched (review). | Fixed: both are skipped, like the other booking repositories. |
| P3 (9/10) | phoneDigits.js | A local number (06...) has no country code, so it could belong to any country. | By design: only numbers with `+` or `00` are compared. |

## What already exists

- The GetUserInfo read from the guest message email. It is now shared by the host email and the guest phone (`userInfoLambda.js`), so the IAM step in `guest_message_email_runbook.md` covers both.
- `findThreadByBookingId` and `isDomitsBookingThreadUniqueError`, for the next PR.

## Failure modes

| Path | Failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Read stays | database error | no | thrown to the caller | nothing yet (not called) |
| Read profile phone | GetUserInfo fails | yes | logged, no match | the message stays a separate WhatsApp chat |
| More than 50 stays | list cut off | yes | logged, no match | the same |
| Two guests, one number | ambiguous | yes | logged, no match | the same |
| Number without country code | no match | yes | no match | the same |

## Not in scope

- Saving the message in the booking chat, and the host's reply going back over WhatsApp: the next PRs.
- Verifying phone numbers at sign-up.
- Channex guests (Airbnb, Booking.com): their phone numbers are not imported.
- Guests of booking requests from a host's own site: their phone is on the booking, but they have no account to show in a chat.
- Email and SMS.
