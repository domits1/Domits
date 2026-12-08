# #3194 Direct booking commission per website plan

Branch: `direct-booking-commission`, on top of `site-checkout-reconcile` (#4204). Issue: #3194. Reviewed commits: f6149dd14, b9ae2ae79 and the merge 94babf236, and after the review of 8 December d1ec87f5c and 2500488ed, each before it was made. Result: no blocking findings.

Stefan decided that a direct booking website charges the host a commission per plan (Essentials 4.9%, Elite 4.5%) on the accommodation amount only, with no fee for the guest. This PR adds the rates, the plan check and the stored amounts. PR B2 uses them when the host accepts a request; until then nothing reads them.

**Run `backend/ORM/migrations/20261208_booking_direct_booking_commission.sql` on test and main before this PR merges.** The three columns are ordinary entity columns, so every booking read selects them; without the migration every booking read fails. The statements use `ADD COLUMN IF NOT EXISTS`, so they are safe when #3839's migration already added the same names. The file ends with a check per schema; all three columns must be listed in test and in main before the merge. Run the rollback only if the first check showed none of the three columns: if #3839 added them, they stay.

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
| P2 (7/10) | migration rollback | Review of 8 December: the rollback drops columns #3839 may have added. | Closed by the rule above: roll back only columns this migration added. |

## Not in scope

- #3839's annual revenue tiers: superseded by the per-plan rule; the column names are reused.
- Requests made before this PR have no commissionable amount: B2 refuses to accept them and asks for a new request.
- A plan other than Elite or Essentials pays 4.9% until a rate is added in the one config file.
