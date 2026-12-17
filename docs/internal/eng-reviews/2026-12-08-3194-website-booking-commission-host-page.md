# #3194 feat(reservations): show the website booking commission and the payment link outcome on the host page

Pull request: #4203
Issue: #3194
Reviewed commits: e049aa6e5, 67725356d and 2563bd95b, and after the reviews of 8 December ec548b645, 4ac36076f, 39b4b9728, 9c4db5f09 and, after the third review, 052c7e338, and after the review of the whole chain 740e0c26a, 5adf242c3 and e80de14e7, each before it was made
Result: no blocking findings

```
Commission column, per reservation row
  ├─ channel booking (bookingtype channex) ─────────▶ a dash
  ├─ website booking (booking_source STANDALONE_SITE)
  │    ├─ commission_amount_cents stored ───────────▶ that amount
  │    ├─ still a request ──────────────────────────▶ "Set on accept"
  │    ├─ declined, none stored ────────────────────▶ a dash
  │    └─ accepted in the old flow, none stored ────▶ 10% of rate x nights, as today
  └─ marketplace booking ────────────────────────────▶ 10% of rate x nights, unchanged

Total column: channel total, else the stored total_price of a website booking, else rate x nights.

Accept answer
  ├─ commission in the answer ──▶ set on the row right away, no reload
  ├─ paymentLink.emailed true ──▶ "Request accepted. The payment link was emailed to the guest."
  ├─ paymentLink.emailed false, with a url ─▶ warning that stays open, with the link to send by hand and a close button
  ├─ no paymentLink (or no url) ────────────▶ "Request accepted." as today
  ├─ 4xx with a message (plain text or { message }) ─▶ that message, the request stays as it was
  └─ 5xx or no message ─────────▶ "Failed to update request status." as today (502 paymentSetupFailed keeps its own path)
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (7/10) | HostReservations.test.js | The answer without a payment link, as for a marketplace booking, had no test of its own. | Fixed in 67725356d: a test pins "Request accepted." |
| P4 (3/10) | HostReservations.js | A website booking without total_price falls back to rate x nights. | Accepted: the site booking request always stores total_price. |
| P1 (9/10) | HostReservations.js | Review of 8 December: the bookings PATCH handler sends a refusal as plain text, so the host still saw the generic message. | Fixed in ec548b645: plain text and { message } are both read; tested through the real request for accept and decline. |
| P2 (8/10) | HostReservations.js | Review of 8 December: with the backend flag off, a website booking accepted in the old flow showed "Set on accept". | Fixed in 4ac36076f: "Set on accept" only for a request; an accepted booking without a stored commission keeps today's display. |
| P2 (8/10) | HostReservations.js | Review of 8 December: after accepting, the row kept "Set on accept" until a reload. | Fixed in 4ac36076f: the commission from the accept answer (commission.amountCents) is set on the row. The backend answer carries it. |
| P3 (6/10) | HostReservations.js | Review of 8 December: a second tab or a lost answer leaves Accept enabled on a booking that is no longer a request. | Accepted: the server refuses a second accept and the host now sees its reason. |
| P2 (8/10) | HostReservations.js | Second review: a declined website request showed 10% of rate x nights. | Fixed in 39b4b9728: a declined request without a stored commission shows a dash. |
| P2 (8/10) | HostReservations.js | Second review: the app closes toasts on click and drag and has no close button, so selecting the payment link closed the warning. | Fixed in 9c4db5f09: this warning sets closeOnClick and draggable to false and shows a close button. |
| P4 (5/10) | HostReservations.refusal.test.js | Second review: the refusal tests do not cover the existing 502 payment setup path. | Accepted: that path is unchanged by this pull request. |
| P1 (9/10) | HostReservations.js | Third review: the app stylesheet hides `.Toastify__close-button` (`toast-notifications.scss`), so the default close button of the warning was invisible and the warning could not be closed. | Fixed in 052c7e338: the warning has its own Close button with a module class; a test renders it and checks it closes the warning. |
| P3 (6/10) | HostReservations.js | Third review: a second tab keeps Accept after the server says the booking is no longer a request. | Accepted, as in the first review: the server refuses it and the host sees the reason. |
| P2 (8/10) | HostReservationDetails.js | Chain review: the reservation details page has its own Accept, which ignored the payment link and showed every refusal as the generic text, so a failed email lost the link there. | Fixed in 5adf242c3: the toasts moved to `utils/requestOutcomeToasts.jsx` in the refactor 740e0c26a and both pages use them. Tested on the details page. |
| P3 (6/10) | HostReservations.js | Chain review: a website booking whose payment link expired still showed its stored commission. | Fixed in e80de14e7: a dash, as nothing was charged. Tested. |
| P3 (5/10) | HostReservations.js | Chain review: a 500 or 502 text from the website accept shows as the generic failure. | Accepted: 5xx bodies can hold raw server text, so only 4xx texts are shown. |

## Not in scope

- An estimate of the commission before accepting: the rate is fixed on the server when the host accepts, so the page says "Set on accept".
- A copy button or a resend action for the payment link.
- Translations: the reservations page is English only.
- The reservation details page shows no commission today.

## How it fits

- The backend part (commission columns, the accept answer with paymentLink, and the 409 with a plain text reason when the host cannot receive payouts) is behind `DIRECT_BOOKING_SITE_CHECKOUT_ENABLED` on the bookings Lambda. With the flag off, accept answers as today and the page shows today's messages.
- This change reaches www only with the release from main. Release it before the backend flag goes on: with the flag on and the old page, a failed email loses the link and refusals show the generic text.

## Checks

- Web `npm test` and backend `npm test` before every commit. The 5 red backend suites are red on acceptance locally too.
- `websiteEditorPageSiteProperties.test.jsx` failed in one full run and in 1 of 5 runs on its own ("explains a save refused for another host's listing"); it passed in the other runs. It does not import anything this pull request changes.

