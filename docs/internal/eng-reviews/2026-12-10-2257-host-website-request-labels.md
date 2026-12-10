# #2257 Website booking requests read right in the host dashboard

Branch: `2257-host-website-request-labels`, base `acceptance`. Issue: #2257, points C7 to C12. Reviewed commits: 162fb6f48, 8fc06d332, 8701ae4a1, 03f73891a, 13e73032c, 803982691, 25a6fc320, e73f290c5, 24464de1b, 0e9843b1e and 74f05d6ea, each before it was made. Result: no blocking findings.

Website requests are bookings with `booking_source` "STANDALONE_SITE", a guest id that starts with "dbw-" and a public reference "DBW-...". The host dashboard showed them as marketplace bookings. Web only; no backend change.

- C7, reservation details. A website request says "Booked via Your website"; a marketplace inquiry keeps "Booked via Inquiry". Check-in shows as "15:00 - 22:00" without seconds, check-out is added as "by 11:00", and a time the listing does not have leaves its line out. A website booking shows its stored total without the rate breakdown, which would not add up to it. The total is "Total paid" only for a paid booking, "Total to pay" while the payment is awaited and "Total" otherwise. The payment method and payment date only show for a paid booking; a cancelled one keeps its cancel date. A declined request says "Request declined": the backend only sets Declined when the host declines or when another request is accepted (`declineInquiryIfOpen`, and the overlap decline in `reservationRepository.js`), never for a payment. The receipt follows the page. The shadowed duplicate receipt label went in its own commit.
- C8, reference. The confirmation is the `public_booking_ref` when there is one, the first six characters of the id otherwise. The reservations search also matches the reference, and the id in any case.
- C9, amounts. `formatBookingAmount` in `utils/bookingCurrency.js` formats the list total, the list commission and every details amount as "€19,131.00" in the booking's currency, and shows "-" for a missing amount instead of €0.00.
- C10, badge. A saved website whose site is PUBLISHED says PUBLISHED on its card and in the editor header; otherwise DRAFT. The card reads it from the live site state the page already loads (`isPublished` next to `isStale`), the editor from `hasLiveSite`, which also drives publish and unpublish.
- C11, Elite text. On the Elite plan the hero is "Build your own website for your listings" and step 1 is "Choose your main listing", pointing at step 3 for the other properties. Essentials, and a plan that is still loading, keep the old text.
- C12, the two 404s. (1) `GET property/bookingEngine/listingDetails`, asked for every booking for a title, city and image, answers 404 for a listing that is not ACTIVE on the marketplace (`getFullActivePropertyById`). The authorized `hostDashboard/single` already returns `property`, `images` and `location`, so the summary is now only asked when those host details do not load. (2) `POST GetUserInfo` with the website guest id "dbw-<uuid>", which is no Cognito user. `fetchUserProfileById` now returns the empty profile for a "dbw-" id without a request, which is what every caller already got after the failed request; the page shows the name, email and now the phone stored on the booking.

## What could go wrong, and the test that closes it

| Risk | Test |
|---|---|
| A label change hides a real payment status | "a %s request shows its stored total as %s, says %s and shows no payment method or date" (Awaiting payment, Payment failed, Pending request, Request declined); "a paid website request shows Total paid, the payment date and the method"; existing cancelledAt and channexAmount tests (cancel date, "Paid via Booking.com", "Payment received", "Card") |
| A marketplace booking loses its channel or total | "keeps the channel of a marketplace request"; "a marketplace request keeps the total worked out from the listing rate"; "keeps the card payment texts for a Domits booking" |
| The receipt still makes up a method or date | "the receipt of a request carries no made-up payment method or date" |
| A website booking without a reference shows no confirmation | "is the start of the reservation id when there is no reference" |
| Search misses the reference, an id in another case, or a name | HostReservations.test.js "finds a website booking by %p" (both cases of reference and id, guest name) |
| Amounts with thousands, cents, zero or no value | bookingCurrency.test.js "shows %p as %s", "shows a dash, not €0.00, for a missing amount", "uses the currency of the booking"; details "shows the total with a thousands separator, like the reservations list" |
| Times show seconds, or an empty line shows | "shows the check-in window and the check-out time without seconds"; "shows one check-in time when the window has no end, and no check-out line without a time" |
| A draft that is not live says PUBLISHED | websiteBuilderPage.test.jsx "says DRAFT when the website is not live" (PREVIEW and no site); "says PUBLISHED when the website is live"; editor "shows a new site as published with its live link" |
| Essentials text changes | "keeps the text about one listing for an Essentials host" next to "speaks of several properties to an Elite host" |
| The fix drops the property or guest from the page | "ask no public listing summary when the host's own listing details load, and still show the property"; "ask no guest profile for a website guest and show the guest stored on the booking"; "fall back to the public listing summary when the host's listing details do not load"; "still ask the guest profile of a Domits guest" |

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (7/10) | HostReservationDetails.js:553 | `channelTotal` now also holds the stored website total; both readers want that meaning, the name says channel | Accepted: a rename to `storedTotal` is a separate refactor |
| P3 (6/10) | downloadReservationReceiptPdf.js:306 | The PDF always writes the payment date and method rows, so an unpaid receipt reads "unavailable" | Accepted: honest instead of made up; hiding the rows is a PDF change |
| P3 (6/10) | websiteLiveSiteState.js:6 | A live site whose listing details fail to load keeps DRAFT on its card | Accepted: the card already shows its fallback preview then, and the next visit reads it again |
| P3 (6/10) | HostReservationDetails.js:1098 | Until the host details answer, the property image is the placeholder; it used to wait for the public summary | Accepted: the page waits for those details anyway, and the first render now comes sooner |
| P3 (5/10) | propertyService.js:1080 (backend) | A listing with check-in rules but no check-out rule gets the default check-out 07:00 from the backend | Accepted: the listing editor shows the same value; backend out of scope |
| P3 (5/10) | HostReservationDetails.js:750 | A cancelled Channex booking no longer shows "Paid via ..." | Accepted: method only for paid bookings, as decided; cancel date and refund status stay |
| P3 (5/10) | HostReservations.js:367 | The search is not trimmed, so a pasted reference with a trailing space finds nothing | Accepted: true for every field before this change |
| P3 (6/10) | fetchUserProfileById.js:4 | The "dbw-" prefix is written in the backend and in the web | Accepted: separate workspaces; the details test pins the web side |

Two web suites (siteHostRouting and websiteEditorPageSiteProperties) each failed once under the full run and passed alone and on the rerun; neither is touched here.

## Not in scope

- The reservations list still asks the public summary for rows without an image, and the messages contact list still looks up "dbw-" guests; both are other pages.
- The receipt PDF keeps its own "EUR 19131.00" amount format.
- Translations: the details labels and the Website page are English for every language, as before.
- A paid date for website bookings: a paid booking still shows its booking date, as before.
