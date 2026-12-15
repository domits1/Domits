import { describe, expect, it } from "@jest/globals";
import { StripeAccountRecoveryAudit } from "database/models/StripeAccountRecoveryAudit";
import { Tables } from "../../ORM/util/database/Tables.js";
import { StripeAccountRecoveryAudit20261130 } from "../../ORM/migrations/20261130_stripe_account_recovery_audit.js";
import { StripeAccountRecoveryCountryMetadata20261202 } from "../../ORM/migrations/20261202_stripe_account_recovery_country_metadata.js";
import {
  columnDefinitions,
  describeOrmConsistency,
  migrationSources,
  readOrmFile,
  recordQueries,
} from "./support/ormConsistencyTestHelpers.js";

const MIGRATION = "20261130_stripe_account_recovery_audit";
const COUNTRY_METADATA_MIGRATION = "20261202_stripe_account_recovery_country_metadata";
const SCHEMAS = [
  { schema: "test", suffix: "_test" },
  { schema: "main", suffix: "" },
];
const EXPECTED_COLUMNS = {
  id: ["uuid", false, null],
  user_id: ["varchar", false, 255],
  previous_account_id: ["varchar", false, 255],
  new_account_id: ["varchar", false, 255],
  stripe_request_id: ["varchar", true, 255],
  recovery_reason: ["varchar", false, 64],
  previous_country: ["varchar", true, 2],
  new_country: ["varchar", true, 2],
  created_at: ["bigint", false, null],
};
const TABLES = [
  {
    table: "stripe_account_recovery_audit",
    entity: StripeAccountRecoveryAudit,
    columns: EXPECTED_COLUMNS,
    indexes: [],
    checks: [],
  },
];

const baseMigration = migrationSources(MIGRATION, StripeAccountRecoveryAudit20261130);
const SOURCES = baseMigration.sources.filter(([name]) => name !== "schema.psql");
const migrationSql = baseMigration.migrationSql;
const countryMetadataSql = () => readOrmFile("migrations", `${COUNTRY_METADATA_MIGRATION}.sql`);
const countryMetadataUp = () =>
  recordQueries((runner) => new StripeAccountRecoveryCountryMetadata20261202().up(runner));
const countryMetadataDown = () =>
  recordQueries((runner) => new StripeAccountRecoveryCountryMetadata20261202().down(runner));

describeOrmConsistency({
  tables: TABLES,
  schemas: SCHEMAS,
  sources: SOURCES,
  dropSources: baseMigration.dropSources,
});

describe("Stripe account recovery audit schema", () => {
  it("matches the main schema snapshot", () => {
    expect(
      columnDefinitions(readOrmFile("schema.psql"), "main.stripe_account_recovery_audit")
    ).toEqual(EXPECTED_COLUMNS);
  });

  it("registers the audit entity in the shared ORM table list", () => {
    expect(Tables).toContain(StripeAccountRecoveryAudit);
  });
});

describe("Stripe account recovery country metadata migration", () => {
  it("adds the new audit columns in both schemas", async () => {
    const queries = await countryMetadataUp();
    const expectedQueries = [
      "ALTER TABLE test.stripe_account_recovery_audit ADD COLUMN IF NOT EXISTS recovery_reason VARCHAR(64) NOT NULL DEFAULT 'account_invalid';",
      "ALTER TABLE test.stripe_account_recovery_audit ADD COLUMN IF NOT EXISTS previous_country VARCHAR(2) NULL;",
      "ALTER TABLE test.stripe_account_recovery_audit ADD COLUMN IF NOT EXISTS new_country VARCHAR(2) NULL;",
      "ALTER TABLE main.stripe_account_recovery_audit ADD COLUMN IF NOT EXISTS recovery_reason VARCHAR(64) NOT NULL DEFAULT 'account_invalid';",
      "ALTER TABLE main.stripe_account_recovery_audit ADD COLUMN IF NOT EXISTS previous_country VARCHAR(2) NULL;",
      "ALTER TABLE main.stripe_account_recovery_audit ADD COLUMN IF NOT EXISTS new_country VARCHAR(2) NULL;",
    ];

    expect(queries.split("\n")).toEqual(expectedQueries);
    const normalizedSql = countryMetadataSql().replaceAll(/\s+/g, " ");
    expectedQueries.forEach((query) => expect(normalizedSql).toContain(query));
  });

  it("removes only the added audit columns in reverse schema order", async () => {
    const queries = await countryMetadataDown();
    const expectedQueries = [
      "ALTER TABLE main.stripe_account_recovery_audit DROP COLUMN IF EXISTS new_country;",
      "ALTER TABLE main.stripe_account_recovery_audit DROP COLUMN IF EXISTS previous_country;",
      "ALTER TABLE main.stripe_account_recovery_audit DROP COLUMN IF EXISTS recovery_reason;",
      "ALTER TABLE test.stripe_account_recovery_audit DROP COLUMN IF EXISTS new_country;",
      "ALTER TABLE test.stripe_account_recovery_audit DROP COLUMN IF EXISTS previous_country;",
      "ALTER TABLE test.stripe_account_recovery_audit DROP COLUMN IF EXISTS recovery_reason;",
    ];

    expect(queries.split("\n")).toEqual(expectedQueries);
    expect(
      readOrmFile("migrations", `${COUNTRY_METADATA_MIGRATION}_rollback.sql`)
        .trim()
        .split("\n")
        .filter(Boolean)
    ).toEqual(expectedQueries);
  });

  it("keeps all smoke writes rolled back and checks only their inserted IDs", () => {
    const sql = countryMetadataSql();
    const smokeIds = [
      "aaaaaaaa-0000-4000-8000-000000000013",
      "aaaaaaaa-0000-4000-8000-000000000014",
    ];
    const finalCheck = sql.slice(sql.lastIndexOf("ROLLBACK;"));

    expect(sql).not.toMatch(/\bCOMMIT\b/i);
    expect(sql.match(/^BEGIN;$/gm)).toHaveLength(smokeIds.length);
    expect(sql.match(/^ROLLBACK;$/gm)).toHaveLength(smokeIds.length);
    expect(finalCheck.match(/count\(\*\)/g)).toHaveLength(smokeIds.length);
    expect(finalCheck.match(/WHERE id IN \(SELECT id FROM smoke_ids\)/g)).toHaveLength(smokeIds.length);
    smokeIds.forEach((id) => expect(finalCheck).toContain(`('${id}'::uuid)`));
  });

  it("retains the original audit table smoke tests", () => {
    const sql = migrationSql();
    expect(sql).not.toMatch(/\bCOMMIT\b/i);
    expect(sql.match(/^BEGIN;$/gm)).toHaveLength(2);
    expect(sql.match(/^ROLLBACK;$/gm)).toHaveLength(2);
  });
});
