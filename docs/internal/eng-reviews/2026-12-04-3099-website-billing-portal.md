# #3099 Let a host manage Elite billing in the Stripe billing portal

Branch: `elite-checkout-billing-portal`, from `acceptance`. Issue: #3099. Reviewed commits: 652269826 and cac59add9, each before it was made. Result: no blocking findings.

A host whose card fails saw "Payment overdue" and had no way to update the card. The plan page now warns the host and has a Manage billing button that opens a Stripe billing portal session; the portal sends the host back to the plan page.

```
plan page
  ├─ status PAST_DUE ───────────────▶ "Your last payment failed. Update your card under Manage billing to keep Elite."
  └─ billingPortalAvailable ────────▶ Manage billing
                                         │ PATCH /property/website/rate-plan { action: "billing_portal" }
                                         ▼  account from the token
                    customer = the Stripe customer of that account's own plan row (never from the body)
                    ├─ none ─────────────────────────────▶ 409 "There is no billing account for your website plan yet."
                    ├─ return address not set ───────────▶ 503 "Billing management is not set up yet..."
                    ▼
                    billingPortal.sessions.create({ customer, return_url: DIRECT_BOOKING_WEBSITE_BILLING_PORTAL_RETURN_URL })
                    ├─ Stripe fails (also when the portal is not set up in Stripe) ─▶ 502, logged, no Stripe details
                    ▼
                    { action: "billing_portal", url } ─▶ the page goes to that URL
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | directBookingWebsiteRatePlanService.js | The customer or the return address of a portal session must not come from the request. | Closed: the customer comes from the plan row of the account in the token, the return address from `DIRECT_BOOKING_WEBSITE_BILLING_PORTAL_RETURN_URL`; a body `customerId` or `returnUrl` does nothing, and another host's customer is never used. |
| P2 (9/10) | propertyController.js | A new route would need an API Gateway resource, an AWS change. | Closed: the existing `PATCH /property/website/rate-plan` takes `{ action: "billing_portal" }`; any other action is 400. |
| P2 (8/10) | directBookingWebsiteRatePlanService.js | Stripe refuses a portal session until the portal is set up in the dashboard. | Closed: answered 502 with a general message and logged with the Stripe error type; the page says to try again. |
| P2 (8/10) | WebsiteBillingPortalAction.jsx | A double click. | Closed: a ref stops a second request before React renders; two sessions would be harmless anyway. |
| P3 (7/10) | WebsiteBillingPortalAction.jsx | While the return address is not set, a host whose payment failed sees the warning but no button. | Accepted: the button only shows when it works; the setting is listed for the go-live. |

Checks: guards broken on purpose, each turned a test red: 4 of 4 (no double click guard, any server message shown, no return address check, the customer taken from the body). Web `npm test`: 356 suites and 5360 tests green. Backend `npm test`: 572 suites green; the 5 red ones are red on acceptance locally too.

## Set up before it works

- AWS: `DIRECT_BOOKING_WEBSITE_BILLING_PORTAL_RETURN_URL` on `PropertyHandler`, the plan page on www (`https://www.domits.com/hostdashboard/settings/rate-plans/direct-booking-website`).
- Stripe, in live and test mode: Settings, Billing, Customer portal. Save the default configuration (sessions fail until it exists), turn on updating payment methods and the invoice history, and fill in the business information with the privacy policy and terms links. Keep cancelling and switching plans off in the portal, because Domits does that on the plan page; if cancelling is turned on, the webhook still follows it.

## Not in scope

- Cancelling or changing the plan in the portal.
