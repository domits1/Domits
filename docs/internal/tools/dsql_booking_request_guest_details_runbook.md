# Booking request guest details columns (2026-12-01)

Runbook for the hand-applied migration under `backend/ORM/migrations/`:

- `20261201_booking_request_guest_details.{js,sql}`
- `20261201_booking_request_guest_details_rollback.sql`

It adds `guest_phone VARCHAR(32)` and `house_rules_accepted_at BIGINT` to `booking` in `test` and `main`. The booking request of a direct booking website stores the guest's phone and the moment the guest accepted the house rules in them; its message goes into the existing `special_request`. Connect as described in [dsql_transitioning_docs.md](./dsql_transitioning_docs.md), as Admin. The cluster is in eu-west-2.

## Apply it to both schemas before the pull request merges

A change under `backend/ORM/` redeploys every Lambda, so merging puts the new model live everywhere at once.

`backend/ORM/models/Booking.js` maps both columns with `select: false` and `insert: false`, so ordinary reads and inserts of a booking never name them (`backend/test/ORM/bookingEntity.test.js` checks the SQL). If the pull request merges before the columns exist, the rest of the platform keeps working, but `POST /public/sites/{siteId}/bookings` reads and writes them by name and answers 503 `booking_service_unavailable` (`42703`) for every website booking request until both statements of main have run. Nothing is stored half.

## Steps

Run the statements of the `.sql` file one at a time, without `BEGIN`, in this order. Stop at the first check that does not match.

1. Column check on both schemas: it lists every (schema, column) pair that exists, with type, length, nullability and default.
   - No rows: go on with step 2.
   - Exactly four rows, `main` and `test` each with `guest_phone` as `character varying`, length 32, and `house_rules_accepted_at` as `bigint`, all `is_nullable` `YES`, no default: it already ran. Run nothing; fill in the Status section if it is empty.
   - Anything else stops here and needs a look before anything runs. Two rows of `test` alone mean an earlier run stopped somewhere after step 4; one to three rows, or a row with another type, length, nullability or default, mean a half or a different change.
2. `sys.jobs` check: expect no running job.
3. `ALTER TABLE test.booking ADD COLUMN IF NOT EXISTS guest_phone VARCHAR(32);`
4. `ALTER TABLE test.booking ADD COLUMN IF NOT EXISTS house_rules_accepted_at BIGINT;`
5. Column check on `test`: expect `guest_phone` as `character varying`, length 32, and `house_rules_accepted_at` as `bigint`, both `is_nullable` `YES`, no default.
6. `SELECT guest_phone, house_rules_accepted_at FROM test.booking LIMIT 1;` runs without an error.
7. `ALTER TABLE main.booking ADD COLUMN IF NOT EXISTS guest_phone VARCHAR(32);`
8. `ALTER TABLE main.booking ADD COLUMN IF NOT EXISTS house_rules_accepted_at BIGINT;`
9. Column check on `main`: the same two rows as in step 5.
10. `SELECT guest_phone, house_rules_accepted_at FROM main.booking LIMIT 1;` runs without an error.
11. Merge the pull request and wait for the deploy.
12. Fill in the Status section below.

Each `ALTER` makes warm Lambdas fail their next statement once with `40001` / `OC001`; a retry succeeds. Run the four back to back in a quiet moment. The columns are empty for existing bookings: there is no backfill, because older requests only mailed the phone.

## Rollback

The safest rollback is to revert the pull request, let it deploy, and leave the empty columns: they do no harm.

Only drop the columns with the `_rollback.sql` file after that revert is deployed. Dropping them earlier makes every website booking request fail, and dropping them loses the stored phones and acceptances. A dropped column keeps counting toward the table's limit of 1,600 columns over its lifetime.

## Status

Not applied yet.
