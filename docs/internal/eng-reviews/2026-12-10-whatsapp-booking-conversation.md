# feat(messaging): put a known guest's WhatsApp messages in their booking conversation

Pull request: #4251
Scope: Email, SMS and WhatsApp channels (step 2: WhatsApp)
Follows: #4241 (find the guest's stay from a WhatsApp number)
Reviewed commits: the branch feat/whatsapp-into-booking-chat
Result: no blocking findings

## What changes

```
WhatsApp webhook ──▶ switch on? ── no ──────────────────────────────▶ separate WhatsApp thread (as before)
                         │ yes
                         ▼
                  find the guest's stay (#4241) ── no match / error ──▶ separate WhatsApp thread
                         │ stay
                         ▼
                  booking conversation (found, or started) ──▶ message stored, sent by the guest,
                                                                metadata: channel, WhatsApp number, connection
                         ▼
                  shown live in the inbox ▶ email to the host
```

Two refactors make this easy and change no behaviour:
- `findOrCreateBookingThread` moved out of `messageService` so the webhook can use it too.
- `IngestionService.storeMessages` split out of `ingestExternalThread`, so messages can be stored in any thread.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | messageService.js send path | A host reply in the booking conversation goes out on Domits only. A guest who wrote on WhatsApp would not get it. | Accepted for this PR: the switch stays off until the next PR sends the reply on WhatsApp. The runbook says so. |
| P2 (8/10) | whatsappService.js `toBookingConversationPayload` | The reply needs the WhatsApp number and connection, but the booking conversation has neither. | Fixed: both are kept in the metadata of each message. Test added. |
| P3 (8/10) | messageRepository.js `createMessageIfNotExists` | Meta sends a webhook again when it gets no answer in time. | Covered: the retry finds the same stay and thread, and the message id already exists there, so nothing is stored twice. |
| P1 (9/10) | whatsappGuestMatcher.js | A failed profile lookup or a cut-off stay list could make the wrong guest look unique, and a Meta retry could then store the message in a second thread, because the duplicate check is per thread (review). | Fixed in #4241, merged into this branch: no match in both cases. Test added here with the real matcher. |
| P2 (8/10) | whatsappGuestMatcher.js `readProfilePhones` | Guests from a host's own site or a channel (`dbw-`, `CHANNEX_GUEST:`, `SITEMINDER_GUEST:`) have no Domits profile. An error on one of those lookups would stop all matching for that host (review). | Fixed: those ids are not looked up. Test added. |
| P2 (8/10) | whatsappService.js `ingestInboundThread` | The duplicate check is per thread, so a message that WhatsApp sends again could be stored in both threads when the match comes out different the second time (review). | Fixed: with the switch on, a message id that is already stored in any thread is skipped. Test added. |
| P3 (8/10) | whatsappGuestMatcher.js `readProfilePhones` | The log only had a count, so the `AccessDeniedException` from the runbook would not show (review). | Fixed: the reasons are logged. Test added. |
| P3 (7/10) | whatsappGuestMatcher.js `findStay` | A website booking keeps the guest's phone on the booking, and that number is not compared. A website guest with the same number as a Domits guest does not make the match ambiguous (review). | Open: the runbook lists it as a decision before the switch goes on. |
| P2 (8/10) | whatsappService.js `resolveIntegrationAccount` | When the business number is unknown and there is only one WhatsApp connection, that host is used as a fallback. Linking to a booking on that path could put a message in the wrong host's inbox (review). | Fixed: only a thread whose business number belongs to the connection is linked. Tests added. |
| P3 (8/10) | whatsappService.js `findGuestStay` | The stay was picked by the time the webhook arrived (review). | Fixed: the time on the message is passed to the matcher. Test added. |
| P2 (7/10) | guestPhoneRepository.js | The profile phone is not checked for `phone_number_verified` (review). | Open: Domits has no phone verification yet, so requiring it would match nobody. The runbook lists it as a decision before the switch goes on. |
| P3 (7/10) | guestMessageNotifier.js `isHiddenInInbox` | A host who hides WhatsApp in the inbox still sees these messages, because the booking conversation is always shown. | Accepted: the message is from the guest of a booking, which the host always sees. |
| P3 (6/10) | whatsappService.js `ingestInboundThread` | Older messages of that number stay in the separate WhatsApp thread. | Accepted: nothing is moved, only new messages go to the booking conversation. |
| P3 (6/10) | whatsappService.js `ingestInboundThread` | A closed booking conversation is not reopened by a new message. | Accepted: the same as a message sent on Domits. |

## What already exists

- The booking conversation lookup and its race handling from `messageService`, now shared.
- `IngestionService` dedup, thread activity and the stored message list used for the email.
- `publishRealtimeMessage` and `GuestMessageNotifier`, called the same way as for any WhatsApp message.

## Failure modes

| Path | Failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Find the stay | database error | yes | `WHATSAPP_GUEST_MATCH_FAILED` logged | the message goes to a separate WhatsApp thread |
| Read a guest profile | GetUserInfo error | yes | `WHATSAPP_GUEST_MATCH_LOOKUP_FAILED` logged, no match | the same |
| Business number unknown | fallback connection | yes | not linked | the same |
| No booking conversation yet | none exists | yes | started for the booking | a new booking conversation in the inbox |
| Two webhooks start the conversation at once | unique index | yes (shared helper) | the second one uses the first one's thread | one conversation |
| Store the message | database error | no | thrown, Meta retries | the message arrives on the retry |

## Not in scope

- Sending the host's reply on WhatsApp: the next PR.
- A WhatsApp mark on each message in the chat screen: a frontend PR after that.
- Moving older WhatsApp messages into the booking conversation.
