import { describe, expect, it } from "@jest/globals";
import { DataSource } from "typeorm";
import { Owner_Statement_Snapshot } from "../../ORM/models/Owner_Statement_Snapshot.js";
import { Tables } from "../../ORM/util/database/Tables.js";
import { OwnerStatementSnapshot20261217 } from "../../ORM/migrations/20261217_owner_statement_snapshot.js";
import {
  describeOrmConsistency,
  loadMetadata,
  migrationSources,
} from "./support/ormConsistencyTestHelpers.js";

const SCHEMAS = [
  { schema: "test", suffix: "_test" },
  { schema: "main", suffix: "" },
];

const TABLES = [
  {
    table: "owner_statement_snapshot",
    entity: Owner_Statement_Snapshot,
    columns: {
      id: ["uuid", false, null],
      host_id: ["varchar", false, 255],
      owner_id: ["uuid", false, null],
      property_scope: ["text", false, null],
      period_start_ms: ["bigint", false, null],
      period_end_ms: ["bigint", false, null],
      currency: ["varchar", false, 3],
      policy_version: ["varchar", false, 100],
      snapshot_type: ["varchar", false, 50],
      snapshot_version: ["int", false, null],
      status: ["varchar", false, 20],
      idempotency_key: ["varchar", false, 255],
      snapshot_data: ["text", false, null],
      generated_at_ms: ["bigint", false, null],
      created_at: ["bigint", false, null],
    },
    indexes: [
      ["UNIQUE ", "owner_statement_snapshot_host_idempotency_unique", "host_id, idempotency_key", ""],
      ["", "owner_statement_snapshot_owner_period_idx", "host_id, owner_id, period_start_ms, id", ""],
    ],
    checks: [
      ["owner_statement_snapshot_period_check", "period_end_ms > period_start_ms"],
      ["owner_statement_snapshot_version_check", "snapshot_version > 0"],
    ],
  },
];

const { sources, dropSources } = migrationSources("20261217_owner_statement_snapshot", OwnerStatementSnapshot20261217);
describeOrmConsistency({ tables: TABLES, schemas: SCHEMAS, sources, dropSources });

describe("Owner statement snapshot entity", () => {
  it("registers in the shared database table list", async () => {
    const source = new DataSource({ type: "postgres", entities: Tables });
    await source.buildMetadatas();
    const tableNames = source.entityMetadatas.map((metadata) => metadata.tableName);
    expect(tableNames).toContain("owner_statement_snapshot");
  });

  it("uses a unique idempotency index and no update timestamp", async () => {
    const metadata = await loadMetadata(Owner_Statement_Snapshot);
    const idempotencyIndex = metadata.indices.find(
      (index) => index.name === "owner_statement_snapshot_host_idempotency_unique"
    );
    expect(idempotencyIndex).toMatchObject({ isUnique: true });
    expect(idempotencyIndex.columns.map((column) => column.databaseName)).toEqual(["host_id", "idempotency_key"]);
    expect(metadata.findColumnWithDatabaseName("updated_at")).toBeUndefined();
  });
});
