import { describe, expect, it } from "@jest/globals";
import { DataSource } from "typeorm";
import { UnifiedInboxChannelPreference } from "database/models/unified/messaging/UnifiedInboxChannelPreference";
import { Tables } from "../../ORM/util/database/Tables.js";
import { UnifiedInboxChannelPreference20261130 } from "../../ORM/migrations/20261130_unified_inbox_channel_preference.js";
import {
  describeOrmConsistency,
  inserts,
  itCountsOnlySmokeRowsInFinalCheck,
  itEndsEveryTransactionInRollback,
  migrationSources,
  smokeBlocks,
  statements,
} from "./support/ormConsistencyTestHelpers.js";

const MIGRATION = "20261130_unified_inbox_channel_preference";
const TABLE = "unified_inbox_channel_preference";

const SCHEMAS = [
  { schema: "test", suffix: "_test" },
  { schema: "main", suffix: "" },
];

const TABLES = [
  {
    table: TABLE,
    entity: UnifiedInboxChannelPreference,
    columns: {
      id: ["uuid", false, null],
      host_id: ["varchar", false, 255],
      platform: ["varchar", false, 50],
      enabled: ["boolean", false, null],
      updated_at: ["bigint", false, null],
    },
    indexes: [["UNIQUE ", "unified_inbox_channel_preference_host_platform_unique", "host_id, platform", ""]],
    checks: [],
  },
];

const { migrationSql, sources: SOURCES, dropSources: DROP_SOURCES } = migrationSources(
  MIGRATION,
  UnifiedInboxChannelPreference20261130
);

describeOrmConsistency({ tables: TABLES, schemas: SCHEMAS, sources: SOURCES, dropSources: DROP_SOURCES });

describe("smoke blocks of the migration SQL", () => {
  const blockFor = (schema) => smokeBlocks(migrationSql()).find((block) => block.includes(`INSERT INTO ${schema}.`));

  itEndsEveryTransactionInRollback(migrationSql);

  itCountsOnlySmokeRowsInFinalCheck(migrationSql, SCHEMAS.length);

  it.each(SCHEMAS)("repeats the host and platform pair only with ON CONFLICT DO NOTHING in $schema", ({ schema }) => {
    const rows = inserts(blockFor(schema)).map(({ row, onConflictDoNothing }) => [
      row.platform,
      row.enabled,
      onConflictDoNothing,
    ]);
    expect(rows).toEqual([
      ["CHANNEX", "false", false],
      ["WHATSAPP", "true", false],
      ["CHANNEX", "true", true],
    ]);
  });
});

describe("upsert smoke statement of the migration SQL", () => {
  const upsertIn = (schema) =>
    smokeBlocks(migrationSql())
      .flatMap(statements)
      .find((statement) => statement.startsWith(`INSERT INTO ${schema}.${TABLE}`) && statement.includes("DO UPDATE"));

  it.each(SCHEMAS)("updates the stored row on the host and platform key, as the repository does, in $schema", ({ schema }) => {
    expect(upsertIn(schema)).toMatch(
      /'WHATSAPP', false, \d+\) ON CONFLICT \(host_id, platform\) DO UPDATE SET enabled = EXCLUDED\.enabled, updated_at = EXCLUDED\.updated_at$/
    );
  });
});

describe("Tables registration", () => {
  it("includes unified_inbox_channel_preference in the entity list", async () => {
    const dataSource = new DataSource({ type: "postgres", entities: Tables });
    await dataSource.buildMetadatas();
    expect(dataSource.entityMetadatas.map(({ tableName }) => tableName)).toContain(TABLE);
  });
});
