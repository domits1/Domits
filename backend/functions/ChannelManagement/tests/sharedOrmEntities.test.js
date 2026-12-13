import fs from "node:fs";
import path from "node:path";
import { DataSource } from "typeorm";
import { Tables } from "../../.shared/integrations/ORM/util/database/Tables.js";

// The repositories talk to the database through the shared integrations ORM, whose entity list is separate from the
// one in backend/ORM. An entity missing there passes every mocked repository test and fails on every live call
// ("No metadata for ... was found"), so this reads the repositories' own imports instead of a hand-kept list.
const REPOSITORIES_DIR = path.join(__dirname, "../../.shared/channelManagement/repositories");
const SHARED_ORM_IMPORT = "../../integrations/ORM/index.js";
const MODEL_IMPORT = /import\s*\{([^}]+)\}\s*from\s*"database\/models\/([^"]+)"/g;

const entitiesUsedByRepositories = () =>
  fs
    .readdirSync(REPOSITORIES_DIR)
    .filter((file) => file.endsWith(".js"))
    .map((file) => fs.readFileSync(path.join(REPOSITORIES_DIR, file), "utf8"))
    .filter((source) => source.includes(SHARED_ORM_IMPORT))
    .flatMap((source) =>
      [...source.matchAll(MODEL_IMPORT)].flatMap(([, names, modelPath]) =>
        names
          .split(",")
          .map((name) => name.trim())
          .filter(Boolean)
          .map((name) => ({ name, entity: require(`database/models/${modelPath}`)[name] }))
      )
    );

describe("ChannelManagement shared ORM entity registry", () => {
  test("registers every entity a channel management repository uses", async () => {
    const dataSource = new DataSource({
      type: "postgres",
      host: "localhost",
      username: "test",
      password: "test",
      database: "test",
      entities: Tables,
    });
    await dataSource.buildMetadatas();

    const used = entitiesUsedByRepositories();
    expect(used.map(({ name }) => name)).toContain("ChannelIntegrationChannel");
    const missing = used.filter(({ entity }) => !dataSource.hasMetadata(entity)).map(({ name }) => name);
    expect(missing).toEqual([]);
  });
});
