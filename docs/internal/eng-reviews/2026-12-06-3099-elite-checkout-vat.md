# #3099 Add 21% VAT to the Elite checkout and show the price excl. VAT

Branch: `elite-checkout-vat`, built on `elite-checkout-allowlist` (#4141) because it changes the same checkout code. Issue: #3099. Reviewed commits: 88e0ebb6e, 893044b9a, 330b341b0, 23969b289 and 5b539fa46, each before it was made. Result: no blocking findings.

Review of 6 December: a 9% rate passed the check, a failed expire still made a second session, a rate change locked the checkout for 10 minutes, and one test name claimed renewals. Fixed in db21426b1, 44aa01daa, 92f26a7d5 and 9d14babb2. A second look the same day found the upgrade still offered without the setting, fixed in 73a78aa4c. Each was reviewed before it was made; the rows below show the result.

Stefan decided that the Elite price of 43 euro is without VAT and that 21% Dutch VAT comes on top at the checkout and on the invoice, without Stripe Tax, which is account wide and would change the other products on the shared Stripe account.

```
PATCH { plan: "elite" }
  ├─ DIRECT_BOOKING_WEBSITE_ELITE_TAX_RATE_ID empty ─────────────▶ 503 "not fully configured", no Stripe call
  │    (the plan answer then has checkoutEnabled false, so the page offers no upgrade)
  ▼
taxRates.retrieve(id)
  ├─ Stripe error ───────────────────────────────────────────────▶ 502, nothing created
  ├─ archived, included in the price, or not 21% ────────────────▶ 503, logged, nothing created
  ▼
open Elite sessions of the account
  ├─ without this tax rate in their metadata ─▶ expired, never returned
  │    └─ expire fails ──────────────────────────────────────────▶ 502, nothing created
  ▼
reuse one with this tax rate, or create one:
  line_items [{ price, quantity 1, tax_rates [id] }], metadata { accountId, plan, taxRateId }
  idempotency key per account, tax rate id and 10 minutes
  the tax rate moves onto the subscription item, so every renewal invoice has VAT
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | websiteEliteCheckout.js | A missing tax rate setting would charge 43 euro without VAT. | Closed: 503 before any Stripe call. |
| P2 (8/10) | directBookingWebsiteRatePlanService.js | Review of 6 December: the plan page still offered the upgrade without the tax rate setting, so every click got a 503. | Closed: the plan answer has `checkoutEnabled` false without the setting; a direct request keeps the 503 "not fully configured". |
| P1 (8/10) | websiteEliteCheckout.js | A wrong tax rate (included in the price, archived, 0%, 9%) charges the wrong amount. | Closed: the rate is read first and refused unless active, exclusive and exactly 21%. A wrong id is a Stripe error and a 502. |
| P1 (8/10) | websiteEliteCheckout.js | An open session from before VAT would be reused by #4141 and paid without VAT. | Closed: sessions carry the tax rate id in their metadata; only those are reused, the others of the account are expired. |
| P2 (8/10) | directBookingWebsiteStripeRepository.js | Within 10 minutes of a tax rate change (or of the deploy) the session key is the same, so Stripe refuses the new request and every retry in those 10 minutes gets a 502. | Closed: the session key is per account, tax rate id and 10 minutes, so a session with another rate never shares a key; two tabs with the same rate still get one session. |
| P3 (6/10) | websiteEliteCheckout.js | An old session whose expire fails stays payable for someone who still has its URL. | Closed: a failed expire answers 502 and no new session is made, so there is never a second payable link; the host tries again. |
| P3 (5/10) | websiteEliteCheckout.js | Review of 6 December: during a rate change, two tabs on two rates, a rate changed back within ten minutes, or two tabs expiring the same old session can give a second link, an expired link or a 502. | Accepted: the rate is only changed with the checkout off, as the set-up steps say; a 502 is fixed by trying again. |
| P4 (5/10) | DirectBookingWebsitePlanSection.jsx | Without a price the card reads "Price unavailable per month excl. VAT". | Accepted: it read "Price unavailable per month" before. |

Checks: every new guard first turned its test red. Web `npm test`: 365 suites and 5473 tests green. Backend `npm test`: 579 suites green; the 5 red ones are red on acceptance locally too.

## Set up before it works

- Stripe, in test and in live mode: a tax rate, type VAT, display name `VAT`, 21%, exclusive, country Netherlands. Nothing else in Stripe changes.
- AWS: `DIRECT_BOOKING_WEBSITE_ELITE_TAX_RATE_ID` on `PropertyHandler`, the id of that tax rate in the same mode as the Elite price. To change the rate later: checkout off, new tax rate, new setting, checkout on after at least ten minutes.
- After the first test-mode checkout: open the subscription in the Stripe Dashboard and check that its item carries the VAT rate, so the renewals have it too.

## Not in scope

- Stripe Tax: account wide, it would change the other products on the shared Stripe account.
- Reverse charge for businesses in other EU countries, and VAT rates of other countries: Stefan decided on a flat 21%.
