import { describe, expect, it } from "@jest/globals";
import { DataSource } from "typeorm";
import { StripeAccountRecoveryAudit } from "database/models/StripeAccountRecoveryAudit";
import { Tables } from "../../ORM/util/database/Tables.js";
import { StripeAccountRecoveryAudit20261130 } from "../../ORM/migrations/20261130_stripe_account_recovery_audit.js";
import { StripeAccountRecoveryCountryMetadata20261202 } from "../../ORM/migrations/20261202_stripe_account_recovery_country_metadata.js";
import {
  columnDefinitions,
  itCountsOnlySmokeRowsInFinalCheck,
  itEndsEveryTransactionInRollback,
  readOrmFile,
  recordQueries,
} from "./support/ormConsistencyTestHelpers.js";

const MIGRATION = "20261130_stripe_account_recovery_audit";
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

const migrationSql = () => readOrmFile("migrations", `${MIGRATION}.sql`);
const recordedMigration = (direction) => () =>
  recordQueries((runner) => new StripeAccountRecoveryAudit20261130()[direction](runner));
const recordedCountryMetadataMigration = (direction) => () =>
  recordQueries((runner) => new StripeAccountRecoveryCountryMetadata20261202()[direction](runner));

describe("StripeAccountRecoveryAudit entity", () => {
  it("maps the audit columns and keeps the table append-only", async () => {
    const dataSource = new DataSource({ type: "postgres", entities: [StripeAccountRecoveryAudit] });
    await dataSource.buildMetadatas();
    const metadata = dataSource.getMetadata(StripeAccountRecoveryAudit);
    const columns = Object.fromEntries(
      metadata.columns.map((column) => [
        column.databaseName,
        [column.type, column.isNullable, column.length ? Number(column.length) : null],
      ])
    );

    expect(metadata.tableName).toBe("stripe_account_recovery_audit");
    expect(columns).toEqual(EXPECTED_COLUMNS);
    expect(metadata.columns.map((column) => column.databaseName)).not.toContain("updated_at");
    expect(metadata.findColumnWithDatabaseName("id").generationStrategy).toBe("uuid");
  });

  it("registers the audit entity in the shared ORM data source", async () => {
    const dataSource = new DataSource({ type: "postgres", entities: Tables });
    await dataSource.buildMetadatas();
    expect(dataSource.entityMetadatas.map(({ tableName }) => tableName)).toContain("stripe_account_recovery_audit");
  });
});

describe("Stripe account recovery audit schema and migration", () => {
  it.each(["test", "main"])("declares the audit columns in %s", async (schema) => {
    expect(columnDefinitions(migrationSql(), `${schema}.stripe_account_recovery_audit`)).toEqual(EXPECTED_COLUMNS);
  });

  it("declares the same columns in the main schema snapshot", async () => {
    expect(columnDefinitions(readOrmFile("schema.psql"), "main.stripe_account_recovery_audit")).toEqual(EXPECTED_COLUMNS);
  });

  it("creates both schemas in the ORM migration record", async () => {
    const recorded = await recordedMigration("up")();
    expect(recorded).toContain("CREATE TABLE IF NOT EXISTS test.stripe_account_recovery_audit");
    expect(recorded).toContain("CREATE TABLE IF NOT EXISTS main.stripe_account_recovery_audit");
  });

  it("drops main before test in the rollback SQL and ORM migration", async () => {
    const rollback = readOrmFile("migrations", `${MIGRATION}_rollback.sql`);
    expect(rollback.indexOf("DROP TABLE IF EXISTS main.stripe_account_recovery_audit")).toBeLessThan(
      rollback.indexOf("DROP TABLE IF EXISTS test.stripe_account_recovery_audit")
    );
    const recorded = await recordedMigration("down")();
    expect(recorded.indexOf("DROP TABLE IF EXISTS main.stripe_account_recovery_audit")).toBeLessThan(
      recorded.indexOf("DROP TABLE IF EXISTS test.stripe_account_recovery_audit")
    );
  });

  it("adds the country metadata columns to both existing audit tables", async () => {
    const recorded = (await recordedCountryMetadataMigration("up")()).join("\n");
    const sql = readOrmFile("migrations", "20261202_stripe_account_recovery_country_metadata.sql");

    for (const schema of ["test", "main"]) {
      expect(recorded).toContain(`ALTER TABLE ${schema}.stripe_account_recovery_audit ADD COLUMN IF NOT EXISTS recovery_reason`);
      expect(recorded).toContain(`ALTER TABLE ${schema}.stripe_account_recovery_audit ADD COLUMN IF NOT EXISTS previous_country`);
      expect(recorded).toContain(`ALTER TABLE ${schema}.stripe_account_recovery_audit ADD COLUMN IF NOT EXISTS new_country`);
      expect(sql).toContain(`ALTER TABLE ${schema}.stripe_account_recovery_audit`);
    }
    expect(recorded).toContain("DEFAULT 'account_invalid'");
  });

  it("rolls back only the added country metadata columns", async () => {
    const recorded = (await recordedCountryMetadataMigration("down")()).join("\n");
    const rollback = readOrmFile("migrations", "20261202_stripe_account_recovery_country_metadata_rollback.sql");

    for (const schema of ["main", "test"]) {
      expect(recorded).toContain(`ALTER TABLE ${schema}.stripe_account_recovery_audit DROP COLUMN IF EXISTS new_country`);
      expect(recorded).toContain(`ALTER TABLE ${schema}.stripe_account_recovery_audit DROP COLUMN IF EXISTS previous_country`);
      expect(recorded).toContain(`ALTER TABLE ${schema}.stripe_account_recovery_audit DROP COLUMN IF EXISTS recovery_reason`);
      expect(rollback).toContain(`ALTER TABLE ${schema}.stripe_account_recovery_audit DROP COLUMN IF EXISTS new_country`);
    }
  });

  itEndsEveryTransactionInRollback(migrationSql);
  itCountsOnlySmokeRowsInFinalCheck(migrationSql, 2);
  itEndsEveryTransactionInRollback(() => readOrmFile("migrations", "20261202_stripe_account_recovery_country_metadata.sql"));
  itCountsOnlySmokeRowsInFinalCheck(
    () => readOrmFile("migrations", "20261202_stripe_account_recovery_country_metadata.sql"),
    2
  );
});
