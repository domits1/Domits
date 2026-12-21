# Owner Statements — Accounting Policy Draft

Related feature: [#633](https://github.com/domits1/Domits/issues/633)  
Related foundation: [PR #3934](https://github.com/domits1/Domits/pull/3934)

## Purpose

Define the accounting rules that must be agreed before implementing owner-statement calculations. This document is a proposal for product and finance review, not an approved accounting policy.

The financial-data endpoint in PR #3934 is a read-only source-data preview. It does not calculate earnings, reconcile Stripe transactions, create statements, or initiate payouts.

## Principles

- Keep owner earnings, statement balances, and actual cash payouts distinct.
- Every calculated amount must be traceable to its source record and rule.
- Use deterministic calculations with decimal-safe arithmetic and explicit currency precision.
- Preserve the inputs and rule version used for each finalized statement.
- Do not silently change approved or published statements when source data changes.
- Do not execute transfers as part of statement generation, approval, or publication.
- Do not treat missing financial data as zero.

## Proposed MVP policy (requires approval)

| Topic | Proposed MVP rule | Decision needed |
| --- | --- | --- |
| Reporting period | Attribute rental income to the stay/check-out period, with a documented split for stays spanning periods | Finance/product to confirm whether stay date, booking date, or transaction date is the official basis |
| Eligible reservations | Include only reservations meeting an agreed completed/eligible status rule | Confirm treatment of cancelled, no-show, modified, and disputed reservations |
| Gross rental revenue | Use the validated rental component, excluding taxes and pass-through charges unless explicitly classified as owner income | Confirm booking fields and included components |
| Refunds | Record refunds as separate negative adjustments linked to the original reservation and period policy | Confirm whether refund follows original stay period or refund transaction date |
| Domits commission | Apply the configured owner/property agreement; do not assume a universal percentage | Confirm source of commission configuration and precedence |
| Channel/payment fees | Deduct only when source transaction and responsibility are known | Confirm whether these are owner- or manager-borne |
| Property expenses | Deduct only from a persisted, approved expense record with an owner/property allocation | Expense ledger and allocation rules are a dependency; do not invent expenses |
| Taxes | Keep tax components separate from rental income and deductions | Tax classification and market-specific treatment require finance review |
| Ownership share | Apply the ownership assignment effective for the relevant period; split where an ownership change overlaps a stay/period | Confirm effective-date semantics and split method |
| Currency | Calculate and report in the source currency; do not convert without a defined FX source, timestamp, and rate policy | Confirm supported currencies and conversion requirements |
| Rounding | Use decimal-safe calculations; round at the documented line-item or statement-total boundary | Finance to approve precision and rounding method |
| Prior balance | Show opening balance, payments, and closing outstanding separately from current-period earnings | Confirm whether carry-forward is in MVP |
| Payment status | Derive from recorded payment allocations, not a manually entered status | Payment ledger/reconciliation integration is required |

## Source-data readiness and known gaps

The financial-data preview now exposes more precise source fields, but the platform still does not provide a complete accounting ledger:

- **Booking amounts:** `booking.total_price` is the legacy major-unit compatibility field. `booking.total_price_minor` is the exact integer minor-unit snapshot and must be interpreted with `booking.currency`. New Channex imports persist source currency and exact minor units. Older Channex rows without a stored currency are unknown even when `total_price` is populated; do not infer EUR. The reviewed backfill skips those rows and logs their IDs. At runtime, the legacy EUR fallback applies to native Domits `direct` and every `inquiry` booking, including native inquiry rows where `booking_source` is `NULL`. Imported channel bookings, including Channex and SiteMinder, require a stored source currency; do not infer EUR from `total_price` or a missing amount. The preview and invoice resolver normalize stored currency codes to uppercase. Creating a new invoice for an imported booking without stored currency is refused with the existing unavailable-currency error; existing invoice records are not rewritten. The customer-facing booking total is not owner net earnings.
- **Refunds:** `refund_requested_amount` records the policy-derived requested amount. In the newer flow, `refunded_amount` is populated from a confirmed Stripe refund response. Historical values may contain policy-requested amounts and must be reconciled before being treated as actual refunds. The booking row remains a refund summary, not a complete refund transaction ledger.
- **Invoices:** New invoice rows persist `currency` and exact minor-unit snapshots for nightly rate, gross, commission, and net amounts. Historical invoices may lack currency or minor-unit snapshots. Invoice rows remain supplemental; their fixed 10% commission is an invoice convention, not an approved owner-agreement commission source.
- **Direct Booking commission:** PR #3839 is still open as of 3 December 2026. It proposes annual revenue tiers and per-booking fields such as `commissionable_accommodation_cents`, `commission_rate`, `commission_amount_cents`, `commission_annual_revenue_cents`, and `commission_year`. Treat that as a pending source, not an available rule, until the PR is merged and Finance/Product confirms it. Do not use the invoice's fixed 10% as a substitute.
- **Stripe settlement:** Stripe charge, balance-transaction, and bank-payout records are not included in the preview; a booking payment ID is only a reference. Refund IDs and statuses do not amount to a full transaction ledger.
- **Expenses:** A persisted property-expense ledger with approval status and owner/property allocation is not available.
- **Other accounting decisions:** Tax treatment, payment/channel-fee responsibility, ownership changes during a stay, FX policy, and rounding still require Finance/Product decisions.

These gaps must be closed or explicitly excluded from MVP calculations before statements can be considered financially complete.

## MVP implementation baseline (provisional)

The first generated draft uses the following technical defaults so the workflow can be exercised without pretending missing data exists. These defaults are versioned as `owner-statement-mvp-v1`; they are not a Finance/Product sign-off and do not make a draft final or payable.

- Include only `Paid` bookings with a recorded `checked_out_at`, a non-cancelled stay, and exactly one finalized invoice.
- Use the finalized invoice's gross minor-unit amount as the accommodation source. The fixed invoice 10% commission and displayed nightly rate are not used to derive owner earnings.
- Attribute gross income evenly across the stay nights using integer minor-unit arithmetic; any residual minor unit is assigned to the earliest nights. A stay crossing a reporting boundary is split by those nightly amounts. Effective-dated ownership shares are applied per night and must total 10000 basis points.
- Include a refund only when its stored normalized refund status is `refunded`, a Stripe refund ID exists, and the stored refunded amount is a valid minor-unit amount. Requested or unconfirmed refunds are excluded and surfaced as warnings. A confirmed refund is attributed across the original stay nights.
- Keep one snapshot per source currency. Do not apply implicit FX conversion.
- Calculate in integer minor units and use the existing deterministic largest-remainder ownership allocator.
- Mark every generated result as preliminary. The available sources do not provide an owner-specific management commission agreement, approved expense allocation, separate tax classification, Stripe settlement allocation or owner-payment ledger. Therefore these drafts show owner share of invoice gross less confirmed refunds, before commission, expenses, channel fees and tax, and do not calculate paid or outstanding balances.

If any eligible completed booking lacks a finalized invoice, exact gross/currency snapshots, matching invoice stay dates and night count, or a complete effective-dated ownership split, draft generation is blocked rather than silently treating that data as zero.

## Recommended calculation model

Keep the implementation separated into these layers:

1. **Validated source records** — bookings, ownership periods, approved expenses, commission rules, refunds, and transaction/payment records.
2. **Calculation service** — deterministic, read-only calculation of income, deductions, owner share, and balance.
3. **Statement snapshot** — persisted version of source references, rule versions, currency, line items, totals, and warnings.
4. **Settlement/reconciliation** — separately matches recorded payments to statement balances.

A statement should not be marked paid solely because a calculated amount exists.

## Required approval before calculation implementation

Product/finance should confirm:

- Revenue attribution basis and period cutoff.
- Reservation eligibility and cancellation/no-show treatment.
- Refund and chargeback timing.
- Commission configuration and precedence.
- Expense responsibility and allocation.
- Tax treatment.
- Ownership effective-date and split behavior.
- Currency conversion policy, if any.
- Precision and rounding.
- Whether opening balances and carry-forward are in MVP.

## Acceptance criteria for this policy step

- [ ] Product/finance review the proposed rules and mark each decision approved or revise it.
- [ ] Each approved rule identifies its source data and owner.
- [ ] Missing source data is documented with an implementation dependency.
- [ ] No calculation code assumes unresolved policy decisions.
- [ ] The approved policy is used as the basis for calculation-service tests and implementation.

## Out of scope

This PR does not implement calculations, statement generation, PDF/CSV export, approval workflows, payment reconciliation, or payouts. Those depend on approved accounting rules and complete source data.
