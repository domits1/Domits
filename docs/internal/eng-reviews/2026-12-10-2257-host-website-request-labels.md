# #2257 Website booking requests read right in the host dashboard

Branch: `2257-host-website-request-labels`, base `acceptance`. Issue: #2257, points C7 to C12. Reviewed commits: 162fb6f48 to 74f05d6ea (first round) and 58b3395b4 to 329207a81 and c18d08db3 to c54f23120 (two rounds of a second review of the whole diff), then the merge of acceptance with #4292 and the receipt fix after it, each before it was made. Result: no blocking findings.

Website requests are bookings with `booking_source` "STANDALONE_SITE", a guest id that starts with "dbw-" and a public reference "DBW-...". The host dashboard showed them as marketplace bookings. Web only; no backend change.

- C7, reservation details. A website request says "Booked via Your website"; a marketplace inquiry keeps "Booked via Inquiry". Check-in shows as "15:00 - 22:00" without seconds, check-out is added as "by 11:00", and a missing time leaves its line out. A website booking shows its stored total without a rate breakdown that would not add up to it. The total is "Total paid" for a paid booking, "Total to pay" while the payment is awaited and "Total" otherwise. Payment method and date are hidden only for Inquiry, Awaiting Payment, Declined and Failed; Paid, Closed and Cancelled keep them as before (a paid then cancelled Channex booking keeps "Paid via Booking.com" and its cancel date). A paid website booking shows no payment date, as no payment time reaches the page; "Booked on" keeps the request date. A declined request says "Request declined": the backend only sets Declined when the host declines or when another request is accepted (`declineInquiryIfOpen` and the overlap decline in `reservationRepository.js`). The receipt follows the page and leaves out the payment date and method rows when it has none.
- C8, reference. The confirmation is the `public_booking_ref` when there is one, the first six characters of the id otherwise. The search also matches the reference and the id in any case, ignores spaces around the query and starts again on page one.
- C9, amounts. `formatBookingAmount` in `utils/bookingCurrency.js` formats the list total and commission and every details amount as "€19,131.00" in the booking's currency. A missing amount shows "-": a booking with no stored total and no listing rate is no longer worked out as €0.00 (`calculateListingRateTotal` on the list, `hasNightlyRate` on the details page and its receipt, which prints "-"); a listing rate of 0 still shows €0.00.
- C10, badge. The live status is read on its own, also when the listing preview fails. PUBLISHED only for a confirmed live site, DRAFT only for a confirmed site that is not live, and no badge while the status is unknown or its read failed; the stored draft status is no longer used. Same rule in the editor header (`isLiveSiteKnown`): only a failed status read hides it, a failed save keeps it, and opening another property forgets the previous status.
- C11, Elite text. On the Elite plan the hero is "Build your own website for your listings" and step 1 is "Choose your main listing", pointing at step 3 for the other properties. Essentials, and a plan that is still loading, keep the old text.
- C12, the two 404s. (1) `GET property/bookingEngine/listingDetails`, asked for every booking, answers 404 for a listing that is not ACTIVE on the marketplace (`getFullActivePropertyById`). The authorised `hostDashboard/single` already returns `property`, `images` and `location`; a marketplace booking only falls back to the public call when those details fail, and a website booking never makes it (title and location from the booking, placeholder image); the reservations list skips it for website rows too. (2) `POST GetUserInfo` with the website guest id "dbw-<uuid>". `fetchUserProfileById` returns the empty profile for a "dbw-" id without a request; the page shows the name and email stored on the booking. A website guest gets no empty phone line: `guest_phone` is `select: false` in the Booking model, so the bookings response never carries it; marketplace guests keep the line.

## What could go wrong, and the test that closes it

| Risk | Test |
|---|---|
| A label change hides a real payment status | "a %s request shows its total as %s, says %s and no payment method or date"; "a paid website request shows Total paid and the method, but no payment date it does not know"; "keeps the channel payment of a booking that was paid and then cancelled"; existing cancelledAt and channexAmount tests |
| A marketplace booking loses its channel, total or payment date | "keeps the channel of a marketplace request"; "a marketplace request on a listing with rate %p shows %s, and %p on the receipt"; "a paid reservation still shows the booking date" |
| The receipt makes up a method or date | "the receipt of a request carries no made-up payment method or date"; downloadReservationReceiptPdf.test.js "leaves out the payment date and method rows of a receipt that has neither" |
| No confirmation without a reference | "is the start of the reservation id when there is no reference" |
| Search misses a match | "finds a website booking by %p" (both cases, spaces around, guest name); "shows the match of a search started from the second page" |
| Amounts with thousands, cents, zero or no value | bookingCurrency.test.js "shows %p as %s", "shows a dash, not €0.00, for a missing amount"; list "shows the total and commission of a Domits booking on a listing with rate %p as %s"; details and receipt "a marketplace request on a listing with rate %p shows %s, and %p on the receipt"; downloadReservationReceiptPdf.test.js "writes a dash, not EUR 0.00, for a total it does not know" |
| Times show seconds or an empty line | "shows the check-in window and the check-out time without seconds"; "shows one check-in time when the window has no end, and no check-out line without a time" |
| A wrong or stale badge | websiteBuilderPage.test.jsx "says PUBLISHED when the website is live and its listing preview %s", "says DRAFT when the website is not live", "shows no status while the live site cannot be read"; editor "says DRAFT for a site that is not live, whatever status the draft stored", "shows no status while the live site cannot be read", "shows no status of the previous property while the next one's status loads", "shows a refused update of a live site as failed (%s)" |
| Essentials text changes | "keeps the text about one listing for an Essentials host" |
| A fix drops the property or guest | "ask no public listing summary when the host's own listing details load, and still show the property"; "ask no public listing summary for a website request when the host's listing details fail either"; "fall back to the public listing summary for a marketplace booking when the host's listing details fail"; "ask no guest profile for a website guest and show the guest stored on the booking"; "leave out the empty phone line of a website guest only: %#"; "still ask the guest profile of a Domits guest"; list "are not asked for a website booking", "are still asked for a marketplace booking without an image" |

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| Should fix (second review) | WebsiteBuilderPage.js, WebsiteEditorPage.js | DRAFT on a live site whose preview failed; stored draft status could survive an unpublish | Fixed in 13b1209ea |
| Should fix (second review) | HostReservations.js | An exact search from page two showed an empty table; no trim | Fixed in 179aae300 |
| Should fix (second review) | downloadReservationReceiptPdf.js | Unpaid receipts printed "Payment date/method: unavailable" | Fixed in e481969ad |
| Should fix (second review) | HostReservationDetails.js | Cancelled bookings lost their payment method | Fixed in 67b49e99b |
| Should fix (second review) | HostReservationDetails.js | A paid website booking showed its request date as payment date | Fixed in 448f46115 |
| Should fix (second review) | HostReservationDetails.js | A website booking still fell back to the public endpoint | Fixed in c5833b2dc |
| Should fix (second review) | HostReservations.js, HostReservationDetails.js | No stored total and no rate showed €0.00 | Fixed in 329207a81 for list and page |
| Should fix (second review) | HostReservationDetails.js | The phone read `guest_phone`, which the response never carries | Removed in 58b3395b4 |
| Should fix (round 2) | HostReservationDetails.js | A website guest still got an "Unavailable" phone line | Fixed in c18d08db3 |
| Should fix (round 2) | HostReservations.js | The list still asked the public summary for website rows | Fixed in 1da9db73f |
| Should fix (round 2) | WebsiteEditorPage.js | A failed save hid PUBLISHED on a live site | Fixed in a67772716 |
| Should fix (round 2) | WebsiteEditorPageSupport.jsx | Another property could show the previous one's status | Fixed in c54f23120 |
| Should fix (round 3) | WebsiteEditorPage.js:920 | A late status answer or a publish that ends after a property switch can set the wrong badge | Not taken over: a narrow race with a cosmetic result; the next load shows the right status |
| Should fix (round 3) | WebsiteBuilderPage.js:1557 | "Open live site" rereads the status but the card keeps PUBLISHED after an unpublish in another tab | Not taken over: the next visit of the page shows the right badge |
| Should fix (round 3) | HostReservationDetails.js:1417 | A GBP channel booking without a stored total shows the listing's euro amounts with a pound sign | Not taken over: the page did this before this branch too |
| P3 (7/10) | HostReservationDetails.js:561 | `channelTotal` also holds the stored website total; the name says channel | Accepted: a rename is a separate refactor |
| Should fix (PR review) | HostReservationDetails.js:820 | The receipt worked a missing rate out as EUR 0.00 while the page shows "-" | Fixed: the receipt uses the page's `resolveReservationTotal` and `hasPriceBreakdown` |
| P3 (6/10) | HostReservationDetails.js:1112 | Until the host details answer, the image is the placeholder | Accepted: the page waits for those details anyway |
| P3 (6/10) | HostReservations.js:542 | Changing the tab or date range from page two keeps the page number | Accepted: from before this branch |
| P3 (6/10) | WebsiteBuilderPage.js:501 | The null cache key that retries a failed preview has no own test | Accepted: the retry rule is pinned in websiteLiveSiteState.test.js |
| P3 (5/10) | HostReservationDetails.js:98 | Cancelled does not prove a payment, so an unpaid cancelled booking shows "Card" | Accepted: Cancelled kept as before this branch, as asked |
| P3 (5/10) | propertyService.js:1080 (backend) | Check-in rules without a check-out rule give the default 07:00 | Accepted: the listing editor shows the same value |

## Not in scope

- The messages contact list still looks up "dbw-" guests.
- Showing the website guest's phone needs the backend to select `guest_phone`.
- The receipt PDF keeps its own "EUR 19131.00" format.
- Translations: the details labels and the Website page stay English for every language.
