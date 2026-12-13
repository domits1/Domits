# Engineering review: Owner Statements currency preview and invoice safeguards (#4135)

Date: 2026-12-03  
Pull request: [#4135](https://github.com/domits1/Domits/pull/4135)  
Issue: [#633](https://github.com/domits1/Domits/issues/633)  
Reviewed commit: updated by the changes in this PR  
Review target: current PR diff and adjacent booking-currency paths.  
Result: the imported-booking currency safeguards and the native-inquiry compatibility case are fixed in this PR. Preview and invoice currency normalization are aligned. The requested production data-impact query remains unrun because this work session has no DSQL connection.

## Findings and decisions

| Severity | Confidence | Finding | Decision |
|---|---:|---|---|
| P2 | 9/10 | `backend/functions/property-owners/business/service/service.js` previously returned EUR for every booking type other than Channex when currency was empty. SiteMinder rows can have both `total_price` and `currency` missing, so the preview showed EUR and omitted the missing-currency warning. | Fixed: EUR fallback now applies only to native Domits `direct` and `inquiry` bookings. SiteMinder and other imported booking types remain unknown without stored currency. Regression coverage added. |
| P2 | 9/10 | `backend/functions/General-Invoicing-CRUD/data/repository.js` inferred EUR for a Channex booking with a populated legacy `total_price` and no stored currency. This allowed invoice creation to finalize an amount whose source currency was unknown. | Fixed: invoice creation uses the same `direct`/`inquiry` EUR fallback as the preview and rejects a missing currency for Channex, SiteMinder and other imported booking types. Regression tests cover Channex, SiteMinder and inquiry behavior. |
| P2 | 9/10 | Native Domits inquiry bookings can be stored with `bookingtype = inquiry`, `booking_source = NULL` and no currency. Restricting the fallback to `STANDALONE_SITE` caused these bookings to appear unknown in the preview and prevented invoice creation, changing their previous EUR behavior. | Fixed: every `inquiry` booking without stored currency now resolves to EUR, independent of `booking_source`, in both resolvers. Both test files cover the null-source case. |
| P3 | 8/10 | The invoice resolver uppercased stored currency codes while the preview resolver only trimmed them, allowing different response formatting for the same stored currency. | Fixed: both resolvers trim and uppercase stored ISO currency codes. Regression coverage checks lowercase stored currency normalization.

The Channex preview correction remains unchanged: an absent stored currency remains unknown regardless of whether `total_price` is non-zero, zero or null.

## Four passes

### Architecture

The PR keeps the existing Owner Statements read-only preview and invoice creation path. It introduces no new service, repository call, database write, payment integration or statement calculation. Both paths now apply the same source-currency decision:

```text
Stored booking currency present?
       |
       +-- yes --> use stored source currency
       |
       +-- no --> native direct OR any inquiry?
                    |
                    +-- yes --> legacy EUR fallback
                    |
                    +-- no --> unknown currency
                               preview: data-quality warning
                               invoice: reject creation
```

This prevents booking amount presence from being treated as proof of currency.

### Code quality

- The preview now explicitly identifies native `direct` and all `inquiry` bookings as the only booking types retaining the legacy EUR fallback.
- Invoice creation uses the same fallback boundary rather than duplicating the prior Channex-specific amount heuristic.
- Missing currency for imported/unsupported booking types is handled explicitly: the preview returns `null`; invoice creation throws the existing `BadRequestException`.
- Both resolvers trim and uppercase stored currency codes. The change does not convert values or create financial totals.

### Tests

The preview service regression test covers:
- Direct Domits bookings with null and empty currency retaining EUR.
- Native inquiry bookings with `booking_source: null` retaining EUR, plus standalone-site inquiry compatibility.
- Lowercase stored currency being normalized to uppercase in the preview.
- Channex bookings with non-zero, zero and missing legacy amount remaining unknown when stored currency is absent.
- SiteMinder bookings with missing amount and currency remaining unknown.
- Missing-currency warning arrays listing every unsupported missing-currency booking, while the Channex-specific array contains only Channex bookings.

Invoice repository tests cover:
- Direct EUR invoice compatibility.
- Channex booking with amount but no stored currency is rejected.
- Channex booking with no amount or currency is rejected.
- SiteMinder booking with no amount or currency is rejected.
- Native inquiry booking with `booking_source: null` and standalone-site inquiry without stored currency both retain the EUR fallback.
- Lowercase stored currency is normalized to uppercase.
- Unsupported currency exponent remains rejected.

### Performance

No performance regression identified. Preview currency resolution runs only on the already-paginated booking candidates. Invoice currency resolution is an in-memory check before amount conversion and invoice insertion. No queries or external calls were added.

## What already exists

- PR #3934 added the read-only financial source-data preview and host-scoped queries.
- PR #4036 added the stored booking and invoice currency/minor-unit fields, plus the distinction between requested and confirmed refunds.
- PR #4047 added the shared booking-money backfill logic. Channex rows without stored currency are skipped and their IDs are logged; standalone-site inquiry bookings have their explicit EUR fallback.
- PR #4122 corrected the booking money runbook to match the no-inference rule for Channex.
- The Channex importer stores the amount and its currency together. Incomplete or unreadable amount/currency pairs are not persisted as valid amounts.
- The SiteMinder importer can create a `siteminder` booking with `total_price: null` and `currency: null` when the reservation amount is unavailable.

## Failure modes

| Code path | Realistic failure | Test coverage | Handling / visible result |
|---|---|---|---|
| Owner Statements preview, Channex booking | Legacy Channex row has amount but no currency | Yes: non-zero, zero and null amount cases | Returns `currency: null` and includes the booking ID in both missing-currency warning arrays |
| Owner Statements preview, SiteMinder booking | SiteMinder import has no readable amount/currency | Yes | Returns `currency: null` and includes the booking ID in the general missing-currency warning array |
| Invoice creation, legacy Channex booking | Stored amount exists but source currency is missing | Yes | Rejects before invoice insert with the existing unavailable-currency error |
| Invoice creation, SiteMinder booking | Amount and stored currency are both missing | Yes | Rejects before invoice insert with the existing unavailable-currency error |
| Owner Statements preview, native inquiry | Inquiry has no stored currency and `booking_source` is null | Yes | Resolves to EUR and does not emit a missing-currency warning |
| Invoice creation, native inquiry | Inquiry has no stored currency and `booking_source` is null | Yes | Creates the invoice using EUR |
| Invoice creation, standalone-site inquiry | Currency is empty but the source is the standalone-site flow | Yes | Applies the legacy EUR fallback |
| Database read fails | Financial source-data repository query fails | Not changed by this PR | Existing Lambda error handling surfaces a failed request |

No unhandled failure introduced by these changes was identified in the reviewed currency paths.

## Release impact

- New invoice creation for older Channex or SiteMinder bookings without stored currency is refused instead of assuming EUR. Hosts see the existing message: `The booking currency is unavailable; an invoice cannot be created safely.`
- Native `direct` and `inquiry` bookings without stored currency retain the EUR fallback, including inquiry rows whose `booking_source` is null.
- Existing invoice records are returned unchanged; this safeguard does not rewrite historical invoices.

## Not in scope

- Owner earnings, commissions, taxes, fee allocation, refunds as a complete transaction ledger, FX conversion, rounding and opening balances: Finance/Product decisions and source-data dependencies remain open.
- Immutable statement snapshots, approvals, exports, settlement and payouts: later #633 phases.
- Historical invoice correction or reconstruction: the change prevents new invoices from inferring missing currency; it does not rewrite existing invoice rows.
- Live database changes or data backfills: no database, Stripe or SSM operation is performed by this PR.
- PR #3839 direct-booking commission tiers: still a separate pending source and not an implemented commission rule.

## Verification

- Reviewed the PR diff and current source for the service, booking repository, Channex importer, SiteMinder importer/profile, invoice repository and relevant tests.
- Fresh Node.js CI and Lambda CI must pass on the amended PR head before the PR checklist is marked green. No local Jest run was performed in this work session.
- No live Stripe API, SSM parameter, or DSQL environment was accessed.
- The suggested read-only impact query was not run because no DSQL connection is available in this work session. Run this in the approved DSQL environment to quantify legacy rows by booking type and source:
  ```sql
  SELECT bookingtype, booking_source, COUNT(*)
  FROM main.booking
  WHERE currency IS NULL OR currency = ''
  GROUP BY 1, 2;
  ```
- Independent second opinion: not performed.
- The engineering review was completed after the PR was opened; this timing is recorded here rather than represented as a pre-PR review.

## Conclusion

The preview and invoice paths now use the same currency-fallback boundary: stored currency is trimmed and uppercased; when it is missing, native `direct` and all `inquiry` bookings resolve to EUR regardless of `booking_source`; Channex, SiteMinder and other imported booking types remain unknown regardless of `total_price`. Preview warnings and invoice rejection therefore stay consistent. The Owner Statements endpoint remains source-data discovery only; financial calculation still requires the outstanding Finance/Product decisions and source-data dependencies.
