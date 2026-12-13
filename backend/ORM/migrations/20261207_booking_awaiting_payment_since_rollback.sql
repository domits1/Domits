-- Roll the code back first (revert the model commit and let it deploy), then run this. The entity selects
-- awaiting_payment_since on every booking read, so dropping it while that code runs breaks every booking read.
-- An unused nullable column is harmless to leave.
ALTER TABLE main.booking DROP COLUMN IF EXISTS awaiting_payment_since;

ALTER TABLE test.booking DROP COLUMN IF EXISTS awaiting_payment_since;
