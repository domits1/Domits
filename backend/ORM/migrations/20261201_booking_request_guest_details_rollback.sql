ALTER TABLE main.booking DROP COLUMN IF EXISTS house_rules_accepted_at;

ALTER TABLE main.booking DROP COLUMN IF EXISTS guest_phone;

ALTER TABLE test.booking DROP COLUMN IF EXISTS house_rules_accepted_at;

ALTER TABLE test.booking DROP COLUMN IF EXISTS guest_phone;
