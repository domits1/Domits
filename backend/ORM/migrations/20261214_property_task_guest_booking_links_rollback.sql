-- Roll the code back first (revert the guest and booking link commits and let it deploy), then run this. The
-- entity selects the columns, so dropping them while the new code is running breaks every task read.
-- Dropping them also forgets which tasks were linked to a guest or a booking. Unverified: whether Aurora DSQL
-- allows DROP COLUMN; an unused nullable column is harmless to leave.
ALTER TABLE main.property_task
    DROP COLUMN IF EXISTS booking_id;

ALTER TABLE main.property_task
    DROP COLUMN IF EXISTS guest_id;

ALTER TABLE test.property_task
    DROP COLUMN IF EXISTS booking_id;

ALTER TABLE test.property_task
    DROP COLUMN IF EXISTS guest_id;
