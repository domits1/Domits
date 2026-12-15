# #3194 Direct booking commission per website plan

Branch: `direct-booking-commission`, on top of `site-checkout-reconcile` (#4204). Issue: #3194. Reviewed commits: f6149dd14, b9ae2ae79 and the merge 94babf236, and after the reviews of 8 December d1ec87f5c, 2500488ed, 246b574ea, fee65c777 and 9a714f8a3, each before it was made. Result: no blocking findings.

Stefan decided that a direct booking website charges the host a commission per plan (Essentials 4.9%, Elite 4.5%) on the accommodation amount only, with no fee for the guest. This PR adds the rates, the plan check and the stored amounts. PR B2 uses them when the host accepts a request. One existing reader already looks at the commissionable amount: the payment retry in `stripeRepository.getPaymentIntentAmount` compares a website booking with its stored total once the amount is set. Only the guest of the booking may call that retry (`booking.guestid !== user.sub` is refused), and a website guest id starts with `dbw-`, which no login token carries, so website bookings cannot reach it.

**Run `backend/ORM/migrations/20261208_booking_direct_booking_commission.sql` on test and main before this PR merges.** The three columns are ordinary entity columns, so every booking read selects them; without the migration every booking read fails. The statements use `ADD COLUMN IF NOT EXISTS`, so they are safe when #3839's migration already added the same names. Run it in autocommit, one statement at a time, as Aurora DSQL needs. Its last query must list, for test and for main: `commissionable_accommodation_cents` and `commission_amount_cents` as bigint, `commission_rate` as numeric with precision 5 and scale 4, all three nullable. If a column already existed with another type, stop and fix it before the merge. There is no schema rollback: the columns hold the fee of every website payment and may predate this migration, so `down()` refuses to drop them. To undo this PR, revert the code; the empty columns do no harm.

```
website booking request (existing flow)
  quote priceBreakdown { nightlyBaseTotal, cleaningFee, total }
  ▼
booking row: total_price_minor = total, commissionable_accommodation_cents = nightlyBaseTotal
  ▼ (PR B2, on accept)
DirectBookingCommissionService.forHost(hostid, commissionable)
  ├─ current website plan (shared scope: ACTIVE, PAST_DUE, TRIALING, now inside its dates) = elite ─▶ 450 bp
  └─ any other plan, or none ─────────────────────────────────────────────────────────▶ 490 bp
  ▼
amountCents = floor((cents x bp + 5000) / 10000), rate "0.0490" or "0.0450"
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | ORM/models/Booking.js | Merging before the migration breaks every booking read and every website request. | Closed by order: the migration is the first go-live step and is idempotent. `select: false` was weighed and rejected because `readByHostId` would need an explicit select that clashes with #4202. |
| P2 (9/10) | .shared/directBookingCommission.js | Rounding in floating point. | Closed: whole cents and basis points; exact half up below 2^53. Tested with half a cent. |
| P2 (8/10) | websitePlanRepository.js | Elite read differently from the website plan. | Closed: the scope moved to `.shared/websitePlanScope.js` in its own refactor commit and both use it. |
| P3 (6/10) | publicSiteBookingRequestService.js | A quote without `nightlyBaseTotal` leaves the amount empty. | Accepted: stored as null; B2 refuses to accept such a request with a clear message. |
| P2 (8/10) | publicSiteBookingRequestService.js | Review of 8 December: a null or blank nightly total was stored as 0, and the calculator took blank text and false as 0. | Fixed in d1ec87f5c: only a number is stored, only a number or digits are accepted. Tested. |
| P3 (7/10) | .shared/directBookingCommission.js | Review of 8 December: the product could lose precision near the largest safe amount. | Fixed in d1ec87f5c with BigInt. Tested. |
| P3 (7/10) | websitePlanRepository.test.js | Review of 8 December: the end-date filter and a failed lookup were not pinned. | Fixed in 2500488ed. |
| P2 (7/10) | migration rollback | Review of 8 December: the rollback drops columns #3839 may have added, and after go-live it would delete the fee records. | Fixed in fee65c777: no rollback file, `down()` refuses with a message. Tested. |
| P3 (6/10) | publicSiteBookingRequestService.js | Second review of 8 December: a quote without a nightly total still becomes a request. | Not changed: the website quote computes `nightlyBaseTotal` in the same step as `total` (`websiteQuoteService.js:265` to `275`), so a valid total always comes with it; refusing requests here would change the website flow while the flag is off. B2 refuses such a request clearly on accept. |
| P3 (6/10) | stripeRepository.js | Second review of 8 December: the stored amount changes the payment retry after a date edit. | Not reachable for website bookings, see the note above. |
| P3 (7/10) | .shared/directBookingCommission.js | Second review of 8 December: an array like `[1500]` passed as an amount. | Fixed in 246b574ea: digits only from a real string. Tested. |
| P2 (7/10) | migration SQL | Third review of 8 December: a column that already existed with another type passed the name check. | Fixed in 9a714f8a3: the file ends with the type check. #3839 used the same types. |
| P2 (7/10) | migration JS | Third review of 8 December: no guard against running the six statements in one transaction. | Fixed in 9a714f8a3, with the same guard as `20261022_review_request_schedule.js`. Tested. |
| P1 (8/10) | ORM/models/Booking.js | Third review of 8 December: the PR is unsafe until both schemas have the columns. | Go-live step 1, see above. Not a code change. |

## Not in scope

- #3839's annual revenue tiers: superseded by the per-plan rule; the column names are reused.
- Requests made before this PR have no commissionable amount: B2 refuses to accept them and asks for a new request.
- A plan other than Elite or Essentials pays 4.9% until a rate is added in the one config file.
