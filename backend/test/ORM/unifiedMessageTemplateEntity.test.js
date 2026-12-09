import { describe, expect, it } from "@jest/globals";
import { DataSource } from "typeorm";
import { UnifiedMessageTemplate } from "database/models/unified/messaging/UnifiedMessageTemplate";
import { Tables } from "../../ORM/util/database/Tables.js";
import { UnifiedMessageTemplate20261209 } from "../../ORM/migrations/20261209_unified_message_template.js";
import {
  describeOrmConsistency,
  inserts,
  itCountsOnlySmokeRowsInFinalCheck,
  itEndsEveryTransactionInRollback,
  migrationSources,
  smokeBlocks,
} from "./support/ormConsistencyTestHelpers.js";

const MIGRATION = "20261209_unified_message_template";
const TABLE = "unified_message_template";

const SCHEMAS = [
  { schema: "test", suffix: "_test" },
  { schema: "main", suffix: "" },
];

const TABLES = [
  {
    table: TABLE,
    entity: UnifiedMessageTemplate,
    columns: {
      id: ["uuid", false, null],
      host_id: ["varchar", false, 255],
      title: ["varchar", false, 100],
      content: ["text", false, null],
      created_at: ["bigint", false, null],
      updated_at: ["bigint", false, null],
    },
    indexes: [["", "unified_message_template_host_idx", "host_id", ""]],
    checks: [],
  },
];

const {
  migrationSql,
  sources: SOURCES,
  dropSources: DROP_SOURCES,
} = migrationSources(MIGRATION, UnifiedMessageTemplate20261209);

describeOrmConsistency({ tables: TABLES, schemas: SCHEMAS, sources: SOURCES, dropSources: DROP_SOURCES });

describe("smoke blocks of the migration SQL", () => {
  const blockFor = (schema) => smokeBlocks(migrationSql()).find((block) => block.includes(`INSERT INTO ${schema}.`));

  itEndsEveryTransactionInRollback(migrationSql);

  itCountsOnlySmokeRowsInFinalCheck(migrationSql, SCHEMAS.length);

  it.each(SCHEMAS)("stores two templates with the same title for one host in $schema", ({ schema }) => {
    const rows = inserts(blockFor(schema)).map(({ row }) => [row.host_id, row.title]);
    expect(rows).toEqual([
      ["smoke-host", "Check-in"],
      ["smoke-host", "Check-in"],
    ]);
  });
});

describe("Tables registration", () => {
  it("includes unified_message_template in the entity list", async () => {
    const dataSource = new DataSource({ type: "postgres", entities: Tables });
    await dataSource.buildMetadatas();
    expect(dataSource.entityMetadatas.map(({ tableName }) => tableName)).toContain(TABLE);
  });
});
