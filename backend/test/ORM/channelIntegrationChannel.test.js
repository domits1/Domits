import { describe, expect, it } from "@jest/globals";
import { readFileSync } from "node:fs";
import path from "node:path";
import { DataSource } from "typeorm";
import { ChannelIntegrationChannel } from "database/models/unified/integrations/ChannelIntegrationChannel";
import { Tables } from "../../ORM/util/database/Tables.js";
import { ChannelIntegrationChannel20261130 } from "../../ORM/migrations/20261130_channel_integration_channel.js";

// Windows checkouts with core.autocrlf get CRLF, and the column parser below splits on "\n".
const read = (name) => readFileSync(path.join(process.cwd(), "ORM", "migrations", name), "utf8").replace(/\r\n/g, "\n");
const MIGRATION = read("20261130_channel_integration_channel.sql");
const ROLLBACK = read("20261130_channel_integration_channel_rollback.sql");

const UNIQUE_INDEX = "channel_integration_channel_channel_listing_unique";
const LISTING_INDEX = "channel_integration_channel_listing_status_idx";

// Design note D7 (#506): column name → nullable.
const COLUMNS = {
  id: false,
  integrationPropertyId: false,
  domitsPropertyId: false,
  hostId: false,
  channexChannelId: false,
  otaCode: false,
  status: false,
  lastErrorCode: true,
  disconnectRequestedAt: true,
  // D5 (2 Dec): Channex calls of a disconnect tried so far; ERROR after 8.
  attemptCount: false,
  createdAt: false,
  updatedAt: false,
};

const createTableColumns = (sql) => {
  const body = /CREATE TABLE IF NOT EXISTS main\.channel_integration_channel \(([\s\S]*?)\n\);/.exec(sql)[1];
  return Object.fromEntries(
    body
      .split(",\n")
      .map((line) => /"?(\w+)"?\s+\w+(?:\(\d+\))?(.*)/.exec(line.trim()))
      .map(([, name, rest]) => [name, !/NOT NULL|PRIMARY KEY/.test(rest)])
  );
};

// Design note D5 and D7 (#506): one row per listing on a Channex channel, written when a host switches it off.
describe("channel_integration_channel table", () => {
  it("the model has the D7 columns with their nullability and is registered", async () => {
    const dataSource = new DataSource({ type: "postgres", entities: [ChannelIntegrationChannel] });
    await dataSource.buildMetadatas();
    const [metadata] = dataSource.entityMetadatas;

    expect(metadata.tableName).toBe("channel_integration_channel");
    expect(Object.fromEntries(metadata.columns.map((column) => [column.propertyName, column.isNullable]))).toEqual(
      COLUMNS
    );
    expect(Tables).toContain(ChannelIntegrationChannel);
  });

  it("the migration creates the same columns as the model, quoted camelCase like the other channel tables", () => {
    expect(createTableColumns(MIGRATION)).toEqual(COLUMNS);
    expect(MIGRATION).toContain('"channexChannelId" VARCHAR(255) NOT NULL');
  });

  // An Airbnb channel carries several listings (D5, 2 Dec): one row per listing on a channel, and two
  // requests for the same listing at once cannot both start.
  it("makes channel and listing unique together, so each listing on a channel has one row", () => {
    expect(MIGRATION).toMatch(
      new RegExp(
        `CREATE UNIQUE INDEX ASYNC IF NOT EXISTS ${UNIQUE_INDEX}\\s+ON main\\.channel_integration_channel \\("channexChannelId", "domitsPropertyId"\\);`
      )
    );
  });

  it("the smoke test proves two listings can share one channel", () => {
    const smoke = MIGRATION.slice(MIGRATION.indexOf("BEGIN;"), MIGRATION.indexOf("ROLLBACK;"));
    expect(smoke).toContain("'smoke-listing-1', 'smoke-host', 'smoke-channex-channel'");
    expect(smoke).toContain("'smoke-listing-2', 'smoke-host', 'smoke-channex-channel'");
  });

  it("indexes listing and status for the worker's hold on a listing that is disconnecting", () => {
    expect(MIGRATION).toMatch(
      new RegExp(
        `CREATE INDEX ASYNC IF NOT EXISTS ${LISTING_INDEX}\\s+ON main\\.channel_integration_channel \\("domitsPropertyId", status\\);`
      )
    );
  });

  // The integration tables exist only in main (checked on DSQL, 20 Nov).
  it("touches only the main schema and leaves no smoke rows behind", () => {
    expect(MIGRATION).not.toMatch(/\btest\./);
    expect(MIGRATION.match(/^BEGIN;/gm)?.length).toBe(MIGRATION.match(/^ROLLBACK;/gm)?.length);
    expect(MIGRATION).not.toMatch(/^COMMIT;/m);
  });

  it("the record and the rollback create and drop the same table and indexes", async () => {
    const statements = [];
    const queryRunner = { query: async (sql) => statements.push(sql) };
    const migration = new ChannelIntegrationChannel20261130();

    await migration.up(queryRunner);
    const up = statements.join("\n");
    expect(up).toContain("CREATE TABLE IF NOT EXISTS main.channel_integration_channel");
    expect(up).toContain(UNIQUE_INDEX);
    expect(up).toContain(LISTING_INDEX);

    statements.length = 0;
    await migration.down(queryRunner);
    expect(statements.join("\n")).toContain("DROP TABLE IF EXISTS main.channel_integration_channel");
    expect(ROLLBACK).toContain("DROP TABLE IF EXISTS main.channel_integration_channel;");
  });
});
