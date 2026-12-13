# Guest message email

Emails a host when a guest sends a message on Domits, through Channex (Booking.com, Airbnb, Vrbo, Expedia) or on WhatsApp (#2260). The code is in `UnifiedMessaging/business/guestMessageNotifier.js`.

## When a host gets an email

- The guest wrote on Domits, through Channex or on WhatsApp. A webhook that arrives twice gives one email.
- The host shows that channel in the inbox (Messages, Preferences). A Channex message follows the booking platform once the booking is linked. Before that, it is only skipped when all four booking platforms are off, the same as the inbox.
- The host has email on for "New guest message" in the communication preferences. With nothing saved, it is on.
- The host has no older unread message in that conversation from the last hour. A burst of messages gives one email.

The email has the property name and a link to the inbox. It does not contain the guest's text.

## Why it starts off

`acceptance` and `main` share the Lambda, so a merge puts the code live for every host at once. Nothing is sent until `GUEST_MESSAGE_EMAIL_ENABLED` is exactly `true`.

## Turning it on

1. In IAM, let the role of the UnifiedMessaging Lambda invoke `GetUserInfo` and `EmailNotificationService` (`lambda:InvokeFunction`).
2. In the Lambda console, check that the timeout of UnifiedMessaging is at least 15 seconds. The email can add up to 3 seconds to sending a message.
3. Under Configuration, Environment variables, add `GUEST_MESSAGE_EMAIL_ENABLED` with the value `true`. Keep the other variables.
4. Send a message from a test guest to a test host whose email you can read. Check that the email arrives, that a second message sends none, and that nothing arrives after the test host switches the setting off.
5. In CloudWatch, search the UnifiedMessaging log for `GUEST_MESSAGE_EMAIL_FAILED` and `GUEST_MESSAGE_EMAIL_TIMED_OUT`. For a failure, the `code` says why. `AccessDeniedException` means step 1 is missing. A timeout means the email took more than 3 seconds; the message itself was still sent.

## Turning it off

Remove the variable or set it to `false`. Messages are not affected.

## Status

Off. Fill in the date it was turned on.
