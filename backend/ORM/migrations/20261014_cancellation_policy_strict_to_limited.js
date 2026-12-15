// Migration record only; nothing executes it. The statements to run, in batches, are in
// 20261014_cancellation_policy_strict_to_limited.sql, and the run order, precondition and
// verification are in docs/internal/tools/dsql_cancellation_policy_strict_to_limited_runbook.md.
// Run it before the #832 code is deployed.
const POLICY_CLEANUP_PROPERTY_IDS = `
  '04b1129b-48ce-47a4-a57d-c84cc785e388',
  '55c69d6c-c0de-474f-a21e-76ae324be398',
  '6eb10283-5821-44f1-9bce-5b865d69abd5',
  '7cf7a0dd-3c45-4d7e-924c-bb1cdc67fbbf',
  '8e5300ff-398b-49eb-9658-6ce26cf3ced6',
  'a2cd5a0d-0233-496f-bdb4-f59df4a122ff'
`;

export class CancellationPolicyStrictToLimited20261014 {
  async up(queryRunner) {
    await queryRunner.query(`
      DELETE FROM main.property_rule
      WHERE property_id = '0c80b5e8-0030-468d-adcf-53cca9ee1ce8'
        AND rule LIKE 'CancellationPolicy:%'
        AND NOT EXISTS (
          SELECT 1 FROM main.property WHERE id = '0c80b5e8-0030-468d-adcf-53cca9ee1ce8'
        );
    `);

    await queryRunner.query(`
      UPDATE main.property_rule
      SET value_new = 'true'
      WHERE rule = 'CancellationPolicy:Flexible'
        AND property_id IN (${POLICY_CLEANUP_PROPERTY_IDS});
    `);

    await queryRunner.query(`
      UPDATE main.property_rule
      SET value = FALSE, value_new = 'false'
      WHERE rule IN ('CancellationPolicy:Moderate', 'CancellationPolicy:Firm', 'CancellationPolicy:Strict')
        AND property_id IN (${POLICY_CLEANUP_PROPERTY_IDS});
    `);

    await queryRunner.query(`
      INSERT INTO main.property_rule (property_id, rule, value, value_new)
      SELECT property_id, 'CancellationPolicy:Limited', value, value_new
      FROM main.property_rule
      WHERE rule = 'CancellationPolicy:Strict';
    `);

    await queryRunner.query(`
      DELETE FROM main.property_rule
      WHERE rule = 'CancellationPolicy:Strict';
    `);

    await queryRunner.query(`
      UPDATE main.booking
      SET cancellation_policy = 'Limited'
      WHERE LOWER(cancellation_policy) = 'strict';
    `);

    await queryRunner.query(`
      UPDATE test.booking
      SET cancellation_policy = 'Limited'
      WHERE LOWER(cancellation_policy) = 'strict';
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(`
      INSERT INTO main.property_rule (property_id, rule, value, value_new)
      SELECT property_id, 'CancellationPolicy:Strict', value, value_new
      FROM main.property_rule
      WHERE rule = 'CancellationPolicy:Limited';
    `);

    await queryRunner.query(`
      DELETE FROM main.property_rule
      WHERE rule = 'CancellationPolicy:Limited';
    `);

    await queryRunner.query(`
      UPDATE main.booking
      SET cancellation_policy = 'Strict'
      WHERE cancellation_policy = 'Limited';
    `);

    await queryRunner.query(`
      UPDATE test.booking
      SET cancellation_policy = 'Strict'
      WHERE cancellation_policy = 'Limited';
    `);
  }
}
