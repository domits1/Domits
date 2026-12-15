import { describe, expect, it } from "@jest/globals";
import { UnifiedMessage } from "../../ORM/models/unified/messaging/UnifiedMessage.js";
import { UnifiedMessagePlatformIdIndex20261215 } from "../../ORM/migrations/20261215_unified_message_platform_id_index.js";
import { loadMetadata, loadMigrationSql } from "./support/migrationSqlTestHelpers.js";

const NAME = "20261215_unified_message_platform_id_index";
const normalise = (sql) => sql.replace(/\s+/g, " ").trim();
const collect = async (direction) => {
  const statements = [];
  await new UnifiedMessagePlatformIdIndex20261215()[direction]({
    query: async (sql) => statements.push(normalise(sql)),
  });
  return statements;
};
const ddl = (sql) =>
  sql
    .split(";")
    .map(normalise)
    .filter((statement) => /^(CREATE|DROP)/.test(statement))
    .map((statement) => `${statement};`);

describe("Unified message platform id index", () => {
  it("indexes the column that the message lookup uses, in both schemas", async () => {
    const metadata = await loadMetadata(UnifiedMessage);
    const column = metadata.findColumnWithPropertyName("platformMessageId").databaseName;

    expect(await collect("up")).toEqual([
      `CREATE INDEX ASYNC IF NOT EXISTS unified_message_platform_message_id_idx_test ON test.unified_message ("${column}");`,
      `CREATE INDEX ASYNC IF NOT EXISTS unified_message_platform_message_id_idx ON main.unified_message ("${column}");`,
    ]);
  });

  it("has the same statements in the SQL files that are run by hand", async () => {
    expect(ddl(loadMigrationSql(`${NAME}.sql`))).toEqual(await collect("up"));
    expect(ddl(loadMigrationSql(`${NAME}_rollback.sql`))).toEqual(await collect("down"));
  });
});
