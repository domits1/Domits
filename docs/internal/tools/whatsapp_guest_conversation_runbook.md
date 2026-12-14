# WhatsApp messages in the guest's booking conversation

Puts a WhatsApp message from a known guest in that guest's booking conversation in the unified inbox, instead of a separate WhatsApp thread with only the phone number. The code is in `UnifiedMessaging/business/whatsappService.js` and `whatsappGuestMatcher.js`.

## When a message goes into the booking conversation

- The message came in on the business number of the host's WhatsApp connection (not through the single-connection fallback).
- The WhatsApp number matches the phone number on the profile of exactly one guest of that host, and every guest profile could be read. Guests from a host's own site or a channel have no Domits profile, so they are not compared.
- That guest has a stay with the host that is not cancelled, declined, failed or expired, and ended at most 14 days before the message was sent. A host with more than 50 such stays gets no match.
- With several stays, it goes to the stay in progress when the message was sent, otherwise the next one, otherwise the one that ended last. A checked-out stay ends at checkout.

Otherwise the message goes to a separate WhatsApp thread, as before. The message keeps the WhatsApp number and connection in its metadata, so a reply can go back on WhatsApp.

## Why it starts off

`acceptance` and `main` share the Lambda, so a merge puts the code live for every host at once. Nothing changes until `WHATSAPP_GUEST_LINK_ENABLED` is exactly `true`.

Do not turn it on before host replies go back on WhatsApp (the next PR). Until then, a reply in the booking conversation reaches the guest in Domits only.

Decide before turning it on: profile phone numbers are not verified at sign-up, so a typo could match another person's number. Domits has no phone verification yet; once it has, only verified numbers should be compared.

Also decide: a booking from a host's own site keeps the guest's phone on the booking, and that number is not compared. When a Domits guest has the same number on their profile, the message goes to the Domits guest's booking conversation.

## Turning it on

1. In IAM, let the role of the UnifiedMessaging Lambda invoke `GetUserInfo` (`lambda:InvokeFunction`). The guest message email needs the same step.
2. Under Configuration, Environment variables, add `WHATSAPP_GUEST_LINK_ENABLED` with the value `true`. Keep the other variables.
3. Give a test guest a booking with a test host, and put the test guest's WhatsApp number on their Domits profile with the country code (`+31...`).
4. Send a WhatsApp message from that number to the host's connected WhatsApp number. Check that it shows in the booking conversation, and that a message from another number still gets a separate WhatsApp thread.
5. In CloudWatch, search the UnifiedMessaging log for `WHATSAPP_GUEST_MATCH_FAILED`, `WHATSAPP_GUEST_MATCH_LOOKUP_FAILED`, `WHATSAPP_GUEST_MATCH_TOO_MANY_STAYS` and `WHATSAPP_GUEST_MATCH_AMBIGUOUS`. `AccessDeniedException` in the `reasons` of `WHATSAPP_GUEST_MATCH_LOOKUP_FAILED` means step 1 is missing.

## Turning it off

Remove the variable or set it to `false`. New WhatsApp messages go to separate WhatsApp threads again. Messages already in a booking conversation stay there.

## Status

Off. Fill in the date it was turned on.
