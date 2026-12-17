DELETE FROM main.property_rule
WHERE property_id = '0c80b5e8-0030-468d-adcf-53cca9ee1ce8'
  AND rule LIKE 'CancellationPolicy:%'
  AND NOT EXISTS (
    SELECT 1 FROM main.property WHERE id = '0c80b5e8-0030-468d-adcf-53cca9ee1ce8'
  );

UPDATE main.property_rule
SET value_new = 'true'
WHERE rule = 'CancellationPolicy:Flexible'
  AND property_id IN (
    '04b1129b-48ce-47a4-a57d-c84cc785e388',
    '55c69d6c-c0de-474f-a21e-76ae324be398',
    '6eb10283-5821-44f1-9bce-5b865d69abd5',
    '7cf7a0dd-3c45-4d7e-924c-bb1cdc67fbbf',
    '8e5300ff-398b-49eb-9658-6ce26cf3ced6',
    'a2cd5a0d-0233-496f-bdb4-f59df4a122ff'
  );

UPDATE main.property_rule
SET value = FALSE, value_new = 'false'
WHERE rule IN ('CancellationPolicy:Moderate', 'CancellationPolicy:Firm', 'CancellationPolicy:Strict')
  AND property_id IN (
    '04b1129b-48ce-47a4-a57d-c84cc785e388',
    '55c69d6c-c0de-474f-a21e-76ae324be398',
    '6eb10283-5821-44f1-9bce-5b865d69abd5',
    '7cf7a0dd-3c45-4d7e-924c-bb1cdc67fbbf',
    '8e5300ff-398b-49eb-9658-6ce26cf3ced6',
    'a2cd5a0d-0233-496f-bdb4-f59df4a122ff'
  );

SELECT COUNT(*) AS limited_rows_already_present
FROM main.property_rule
WHERE rule = 'CancellationPolicy:Limited';

SELECT
  (SELECT COUNT(*) FROM main.property_rule WHERE rule = 'CancellationPolicy:Strict') AS strict_property_rules,
  (SELECT COUNT(*) FROM main.booking WHERE LOWER(cancellation_policy) = 'strict') AS strict_bookings_main,
  (SELECT COUNT(*) FROM test.booking WHERE LOWER(cancellation_policy) = 'strict') AS strict_bookings_test;

INSERT INTO main.property_rule (property_id, rule, value, value_new)
SELECT strict_rule.property_id, 'CancellationPolicy:Limited', strict_rule.value, strict_rule.value_new
FROM main.property_rule AS strict_rule
WHERE strict_rule.rule = 'CancellationPolicy:Strict'
  AND NOT EXISTS (
    SELECT 1
    FROM main.property_rule AS limited_rule
    WHERE limited_rule.property_id = strict_rule.property_id
      AND limited_rule.rule = 'CancellationPolicy:Limited'
  )
LIMIT 1000;

DELETE FROM main.property_rule
WHERE rule = 'CancellationPolicy:Strict'
  AND property_id IN (
    SELECT limited_rule.property_id
    FROM main.property_rule AS limited_rule
    WHERE limited_rule.rule = 'CancellationPolicy:Limited'
      AND EXISTS (
        SELECT 1
        FROM main.property_rule AS strict_rule
        WHERE strict_rule.property_id = limited_rule.property_id
          AND strict_rule.rule = 'CancellationPolicy:Strict'
      )
    LIMIT 1000
  );

UPDATE main.booking
SET cancellation_policy = 'Limited'
WHERE id IN (
  SELECT id FROM main.booking WHERE LOWER(cancellation_policy) = 'strict' LIMIT 1000
);

UPDATE test.booking
SET cancellation_policy = 'Limited'
WHERE id IN (
  SELECT id FROM test.booking WHERE LOWER(cancellation_policy) = 'strict' LIMIT 1000
);

SELECT
  (SELECT COUNT(*) FROM main.property_rule WHERE rule = 'CancellationPolicy:Strict') AS strict_property_rules_left,
  (SELECT COUNT(*) FROM main.property_rule WHERE rule = 'CancellationPolicy:Limited') AS limited_property_rules,
  (SELECT COUNT(*) FROM main.booking WHERE LOWER(cancellation_policy) = 'strict') AS strict_bookings_left_main,
  (SELECT COUNT(*) FROM test.booking WHERE LOWER(cancellation_policy) = 'strict') AS strict_bookings_left_test;

SELECT
  property_id,
  SUM(CASE WHEN value = TRUE OR value_new = 'true' THEN 1 ELSE 0 END) AS active_policies
FROM main.property_rule
WHERE rule LIKE 'CancellationPolicy:%'
GROUP BY property_id
HAVING SUM(CASE WHEN value = TRUE OR value_new = 'true' THEN 1 ELSE 0 END) <> 1;
