# #3194 feat(reservations): show the website booking commission and the payment link outcome on the host page

Pull request: added after the pull request is opened
Issue: #3194
Reviewed commits: e049aa6e5, 67725356d and 2563bd95b, each before it was made
Result: no blocking findings

```
Commission column, per reservation row
  ├─ channel booking (bookingtype channex) ─────────▶ a dash
  ├─ website booking (booking_source STANDALONE_SITE)
  │    ├─ commission_amount_cents stored ───────────▶ that amount
  │    └─ not stored yet (request) ─────────────────▶ "Set on accept"
  └─ marketplace booking ────────────────────────────▶ 10% of rate x nights, unchanged

Total column: channel total, else the stored total_price of a website booking, else rate x nights.

Accept answer
  ├─ paymentLink.emailed true ──▶ "Request accepted. The payment link was emailed to the guest."
  ├─ paymentLink.emailed false, with a url ─▶ warning that stays open, with the link to send by hand
  ├─ no paymentLink (or no url) ────────────▶ "Request accepted." as today
  ├─ 4xx with a message ────────▶ that message, the request stays as it was
  └─ 5xx or no message ─────────▶ "Failed to update request status." as today (502 paymentSetupFailed keeps its own path)
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (7/10) | HostReservations.test.js | The answer without a payment link, as for a marketplace booking, had no test of its own. | Fixed in 67725356d: a test pins "Request accepted." |
| P4 (3/10) | HostReservations.js | A website booking without total_price falls back to rate x nights. | Accepted: the site booking request always stores total_price. |

## Not in scope

- An estimate of the commission before accepting: the rate is fixed on the server when the host accepts, so the page says "Set on accept".
- A copy button or a resend action for the payment link.
- Translations: the reservations page is English only.
- The reservation details page: it shows no commission today.

## How it fits

- The backend part (commission columns, the accept answer with paymentLink, and the 409 with code HOST_PAYOUTS_NOT_READY when the host cannot receive payouts) is behind `DIRECT_BOOKING_SITE_CHECKOUT_ENABLED` on the bookings Lambda. With the flag off, accept answers as today and the page shows today's messages.
- This change reaches www only with the release from main.
