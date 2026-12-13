import { describe, expect, it } from "@jest/globals";
import { DataSource } from "typeorm";
import {
  columnLines,
  describeOrmConsistency,
  inserts,
  itCountsOnlySmokeRowsInFinalCheck,
  itEndsEveryTransactionInRollback,
  loadMetadata,
  readOrmFile,
  recordQueries,
  smokeBlocks,
  statements,
} from "./support/ormConsistencyTestHelpers.js";
import { SiteMinderAriOutbox } from "database/models/channelManagement/SiteMinderAriOutbox";
import { Tables } from "../../ORM/util/database/Tables.js";
import { Tables as IntegrationTables } from "../../functions/.shared/integrations/ORM/util/database/Tables.js";
import { SiteMinderAriOutbox20261201 } from "../../ORM/migrations/20261201_siteminder_ari_outbox.js";

const MIGRATION = "20261201_siteminder_ari_outbox";
const TABLE = "siteminder_ari_outbox";

const SCHEMAS = [
  { schema: "test", suffix: "_test" },
  { schema: "main", suffix: "" },
];

const TABLES = [
  {
    table: TABLE,
    entity: SiteMinderAriOutbox,
    columns: {
      id: ["uuid", false, null],
      domitspropertyid: ["varchar", false, 255],
      datefrom: ["int", false, null],
      dateto: ["int", false, null],
      source: ["varchar", false, 30],
      status: ["varchar", false, 20],
      attemptcount: ["int", false, null],
      nextattemptat: ["bigint", true, null],
      failurereason: ["text", true, null],
      createdat: ["bigint", false, null],
      updatedat: ["bigint", false, null],
      processedat: ["bigint", true, null],
    },
    indexes: [
      ["", "siteminder_ari_outbox_ready_idx", "status, domitspropertyid, createdat", ""],
      ["", "siteminder_ari_outbox_stale_idx", "status, updatedat", ""],
    ],
    checks: [],
  },
];

const SOURCES = [
  [`${MIGRATION}.sql`, async () => readOrmFile("migrations", `${MIGRATION}.sql`)],
  ["schema.psql", async () => readOrmFile("schema.psql")],
  [`${MIGRATION}.js up()`, () => recordQueries((runner) => new SiteMinderAriOutbox20261201().up(runner))],
];

const DROP_SOURCES = [
  [`${MIGRATION}_rollback.sql`, async () => readOrmFile("migrations", `${MIGRATION}_rollback.sql`)],
  [`${MIGRATION}.js down()`, () => recordQueries((runner) => new SiteMinderAriOutbox20261201().down(runner))],
];

describeOrmConsistency({ tables: TABLES, schemas: SCHEMAS, sources: SOURCES, dropSources: DROP_SOURCES });

describe.each(SOURCES)("%s", (_label, loadSql) => {
  it.each(SCHEMAS)("starts a row as PENDING with no attempts in $schema", async ({ schema }) => {
    expect(columnLines(await loadSql(), `${schema}.${TABLE}`)).toEqual(
      expect.arrayContaining([
        "status VARCHAR(20) NOT NULL DEFAULT 'PENDING'",
        "attemptcount INTEGER NOT NULL DEFAULT 0",
      ])
    );
  });
});

describe("siteminder_ari_outbox entity defaults", () => {
  it("defaults status to PENDING and attemptcount to 0, as the table does", async () => {
    const metadata = await loadMetadata(SiteMinderAriOutbox);
    const defaults = ["status", "attemptcount"].map((column) => metadata.findColumnWithDatabaseName(column).default);
    expect(defaults).toEqual(["PENDING", 0]);
  });
});

describe("migration SQL smoke tests", () => {
  const migrationSql = () => readOrmFile("migrations", `${MIGRATION}.sql`);
  const smokeId = "aaaaaaaa-0000-4000-8000-000000000001";
  const blockFor = (schema) =>
    smokeBlocks(migrationSql()).find((block) => inserts(block).some((insert) => insert.table === `${schema}.${TABLE}`));

  it.each(SCHEMAS)("inserts a row without status or attemptcount and reads both defaults back in $schema", ({ schema }) => {
    const block = blockFor(schema);
    const [insert] = inserts(block);

    expect(insert.row).not.toHaveProperty("status");
    expect(insert.row).not.toHaveProperty("attemptcount");
    expect(statements(block).filter((statement) => statement.startsWith("SELECT "))).toEqual([
      `SELECT status AS default_status_should_be_pending FROM ${schema}.${TABLE} WHERE id = '${smokeId}'`,
      `SELECT attemptcount AS default_attemptcount_should_be_zero FROM ${schema}.${TABLE} WHERE id = '${smokeId}'`,
    ]);
  });

  itEndsEveryTransactionInRollback(migrationSql);

  itCountsOnlySmokeRowsInFinalCheck(migrationSql, SCHEMAS.length * TABLES.length);
});

describe("Tables registration", () => {
  it.each([
    ["the database package", Tables],
    ["the shared integrations package, which the write sites and the worker use", IntegrationTables],
  ])("registers siteminder_ari_outbox in %s", async (_label, entities) => {
    const dataSource = new DataSource({ type: "postgres", entities });
    await dataSource.buildMetadatas();
    expect(dataSource.entityMetadatas.map(({ tableName }) => tableName)).toContain(TABLE);
  });
});
