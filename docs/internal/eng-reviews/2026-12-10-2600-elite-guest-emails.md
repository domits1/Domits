# #2600 Guest emails of the website in the Elite style

Branch: `2600-elite-guest-emails`, base `acceptance`. Issue: #2600. Each commit was reviewed before it was made; the second review ran three rounds. Result: no blocking findings.

The "request received" email and the "request accepted" email with the Stripe payment link of #4211 are now HTML in the Elite email design with a plain text version. Only the content changes: when and how they are sent stays the same. `business/guestEmailLayout.js` builds the table layout with inline styles only; `business/guestEmails.js` fills it; `data/guestEmailDetailsRepository.js` reads the site name, place, check-in and check-out times, main photo and site address. Both payloads carry `senderName` (site name) and `replyTo` (host); the email Lambda in production ignores them until the change on branch `2600-email-sender-name` is deployed.

What could go wrong, and how it is closed:
- A guest or host name breaks the HTML: every value is escaped, subjects are one line (`escapes every value from the host or the guest...`).
- An email client shows no images or no styles: the photo has an `alt`, the content does not depend on it, the button is a table cell for Outlook, and the text version is complete (`leaves out what it does not know...`).
- A link that is not https or a site that is not reachable yet: never linked (only an active domain); a payment link that is not https makes the send fail, so the accept reports `emailed: false` and the host sees the link.
- A failed read of the details or the host: the email still goes out without those parts, and the reasons are logged (`keeps the details it could read...`, `still sends the request emails without the site details...`, `sends the payment link under the site name...`).
- Check-out time: `checkOutFrom` is the check-out time and `checkOutTill` the late check-out, as in the listing editor (`HostPropertyTabContent.js:1879-1900`); with no `property_checkin` row no time is shown.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (8/10) | EmailNotificationService-source/index.mjs | A cut at 64 UTF-16 units could split an emoji | Fixed before the commit |
| P3 (8/10) | publicSiteBookingRequestService.js | A failed details read was logged without its cause | Fixed before the commit |
| P3 (7/10) | guestEmailLayout.js | The layout was compacted in the same commit as the payment link email | Accepted: needed to stay under 1000 lines; the full text tests show no output change |
| P3 (6/10) | guestEmailDetailsRepository.js | The photo query and the served domain query repeat ReviewSystem and SiteCheckoutRepository | Accepted: importing SiteCheckoutRepository loads stripeRepository.js, which reads the Stripe secret on import |
| Should fix (second review) | EmailNotificationService-source/index.mjs | Reply-to accepted control characters and accents, so SES could refuse the whole email | Fixed; then moved to branch `2600-email-sender-name` |
| Should fix (second review) | guestEmails.js | "Reply and the host will answer" was shown without a working reply-to | Removed here; it comes back with the sender branch |
| Should fix (second review) | guestEmailDetailsRepository.js | One failed read dropped all details | Fixed with `Promise.allSettled` |
| Should fix (second review) | guestEmailLayout.js | The button lost its padding in classic Outlook | Fixed: a table cell with `bgcolor` and padding |
| Should fix (second review) | guestEmails.js | Departure should use `checkOutTill` | Not taken over: `till` is the late check-out in the listing editor |
| Should fix (second review, round 2) | guestEmails.js | Step 2 promised a payment link email also while website checkout is off | Fixed: "If the host accepts, you will hear how to pay." |
| Should fix (second review, round 2) | guestEmailDetailsRepository.js | A pending fallback domain may not be reachable (it depends on a PropertyHandler setting) | Fixed: only an active domain is linked |
| Minor (second review, round 2) | guestEmailDetailsRepository.js; send tests | A failed site read linked to the site root; fixtures had no total or guests | Fixed: no link without site data; fixtures and checks added |
| Should fix (second review, round 3) | guestEmailDetailsRepository.js | The emails read the times from the live listing while the site shows the published snapshot, so an edit without a republish differs | Not taken over: the live listing is where the host sets the times; a listing without a `property_checkin` row shows no time instead of a guessed one |

## Not in scope

- The sender name and reply-to in the email Lambda: branch `2600-email-sender-name`, deployed by hand. The plan is in the PR.
- The host email and the paid and expired emails: unchanged.
