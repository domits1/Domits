# Direct Booking commission schema

## Scope

This additive migration stores the accommodation-only quote base, the applied annual commission snapshot, and the time a booking first becomes Paid. The code that calculates and applies commission is in the dependent Direct Booking commission implementation PR.

## Deployment

The Booking entity is selected by multiple Lambdas. In the foundation release, all six new entity fields use `select: false` and `insert: false`, so ordinary booking reads and inserts remain compatible before the DDL is applied. The dependent runtime PR removes those safeguards and starts reading and writing the fields; do not merge or deploy that PR until the schema is verified in both `test.booking` and `main.booking`.

1. Connect to Aurora DSQL as Admin.
2. Run the initial column and `sys.jobs` queries in `backend/ORM/migrations/20261208_direct_booking_commission.sql`.
3. Run each ALTER statement individually in the order shown. Do not wrap the statements in a transaction.
4. Wait for schema jobs to finish and verify all six nullable columns exist in both schemas with the expected types.
5. Run the smoke reads in the SQL file against both schemas.
6. Apply the two covering-index statements in `backend/ORM/migrations/20261208_direct_booking_commission_paid_index.sql` as separate DDL operations. Wait for the `sys.jobs` entries to complete before deploying.
7. Only then merge and deploy the dependent runtime PR, which removes the temporary entity safeguards and activates the six fields in booking and Stripe flows.

The JavaScript migration mirrors the DDL for the repository migration runner. The SQL file is the operator runbook for Aurora DSQL.

## Data and reporting semantics

- `paid_at` is a UTC Unix timestamp in milliseconds written in the same transaction that changes a booking to `Paid`.
- New Standalone Site requests store the accommodation subtotal in `commissionable_accommodation_cents`. It is sourced from the server-revalidated quote's `nightlyBaseTotal`, not the guest total.
- `commission_rate`, `commission_amount_cents`, `commission_annual_revenue_cents`, and `commission_year` preserve the rate and annual revenue snapshot used for the payment.
- Historical bookings are not backfilled. In particular, do not infer `paid_at` from `createdat`: request creation time is not proof of payment time. Older paid bookings without `paid_at` are excluded from the new paid-volume query.
- Existing marketplace bookings and legacy Standalone Site bookings without an accommodation-only quote base retain their existing payment calculation.

## Rollback

Deploy code that no longer reads or writes these fields before dropping them. Then run each statement in `backend/ORM/migrations/20261208_direct_booking_commission_rollback.sql` separately, without a transaction. The nullable columns are safe to leave unused, which is preferable to dropping them while any deployed Lambda still maps them.


## Annual paid-volume query index

The commission query filters by host, booking source, Paid status, and a UTC `paid_at` range while aggregating the commissionable accommodation amount. Apply the covering indexes in `backend/ORM/migrations/20261208_direct_booking_commission_paid_index.sql` to both schemas. Index creation is asynchronous in Aurora DSQL; wait for its `sys.jobs` entry to complete, then verify `pg_index.indisvalid` is true for both new indexes before deploying the runtime Lambda.

Do not run the index DDL before the six columns in the base migration exist.
