# WhatsApp messages in the guest's booking conversation

Puts a WhatsApp message from a known guest in that guest's booking conversation in the unified inbox, instead of a separate WhatsApp thread with only the phone number. The code is in `UnifiedMessaging/business/whatsappService.js` and `whatsappGuestMatcher.js`.

## When a message goes into the booking conversation

- The message came in on the business number of the host's WhatsApp connection (not through the single-connection fallback).
- The WhatsApp number matches the phone number on the profile of exactly one guest of that host, and every guest profile could be read. Guests from a host's own site or a channel have no Domits profile, so they are not compared.
- That guest has a stay with the host that is not cancelled, declined, failed or expired, and ended at most 14 days before the message was sent. A host with more than 50 such stays gets no match.
- With several stays, it goes to the stay in progress when the message was sent, otherwise the next one, otherwise the one that ended last. A checked-out stay ends at checkout.

Otherwise the message goes to a separate WhatsApp thread, as before. The message keeps the WhatsApp number and connection in its metadata, so a reply can go back on WhatsApp.

## Where the host's reply goes

- The reply goes to the guest on WhatsApp when the guest's last message in the booking conversation came in on WhatsApp less than 24 hours ago and the host's WhatsApp is still connected. It stays in the booking conversation too.
- Otherwise it goes on Domits, as before. After 24 hours WhatsApp only accepts approved templates, which Domits does not send yet.
- A reply that failed on WhatsApp can be retried from the chat, and goes to WhatsApp again. When the host disconnected WhatsApp, the retry is refused until it is connected again. More than 24 hours after the guest's last WhatsApp message it is refused too, and the host can send a new message on Domits.

## Why it starts off

`acceptance` and `main` share the Lambda, so a merge puts the code live for every host at once. Nothing changes until `WHATSAPP_GUEST_LINK_ENABLED` is exactly `true`.

The same switch sends host replies back on WhatsApp. With it off, every reply goes on Domits.

Decide before turning it on: profile phone numbers are not verified at sign-up, so a typo could match another person's number. Domits has no phone verification yet; once it has, only verified numbers should be compared.

Also decide: a booking from a host's own site keeps the guest's phone on the booking, and that number is not compared. When a Domits guest has the same number on their profile, the message goes to the Domits guest's booking conversation.

Also do before turning it on for every host:

- Add an index on `platformMessageId` alone. With the switch on, every WhatsApp message is looked up by that id in all threads, and the index from migration 006 starts with `threadId`, so it does not help.
- Limit how many guest profiles are read at once. One message can read up to 50 profiles at the same time.
- Show the host a note when their WhatsApp is disconnected. The reply then goes on Domits only, while the guest may be waiting on WhatsApp.

## Turning it on

1. In IAM, let the role of the UnifiedMessaging Lambda invoke `GetUserInfo` (`lambda:InvokeFunction`). The guest message email needs the same step.
2. Under Configuration, Environment variables, add `WHATSAPP_GUEST_LINK_ENABLED` with the value `true`. Keep the other variables.
3. Give a test guest a booking with a test host, and put the test guest's WhatsApp number on their Domits profile with the country code (`+31...`).
4. Send a WhatsApp message from that number to the host's connected WhatsApp number. Check that it shows in the booking conversation, and that a message from another number still gets a separate WhatsApp thread.
5. Reply as the host in that booking conversation. Check that the reply arrives on the test guest's WhatsApp.
6. In CloudWatch, search the UnifiedMessaging log for `WHATSAPP_GUEST_MATCH_FAILED`, `WHATSAPP_GUEST_MATCH_LOOKUP_FAILED`, `WHATSAPP_GUEST_MATCH_TOO_MANY_STAYS` and `WHATSAPP_GUEST_MATCH_AMBIGUOUS`. `AccessDeniedException` in the `reasons` of `WHATSAPP_GUEST_MATCH_LOOKUP_FAILED` means step 1 is missing.

## Turning it off

Remove the variable or set it to `false`. New WhatsApp messages go to separate WhatsApp threads again. Messages already in a booking conversation stay there. Host replies go on Domits again, and a failed WhatsApp reply can no longer be retried.

## Status

Off. Fill in the date it was turned on.
