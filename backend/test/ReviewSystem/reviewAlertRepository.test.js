jest.mock("database", () => ({ __esModule: true, default: { getInstance: jest.fn() } }));
import { DataSource, InsertQueryBuilder, UpdateQueryBuilder } from "typeorm";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Review_Alert } from "../../ORM/models/Review_Alert.js";
import { Tables } from "../../ORM/util/database/Tables.js";
import { CreateReviewAlert20261113 } from "../../ORM/migrations/20261113_create_review_alert.js";
import { ReviewAlertEmailClaim20261216 } from "../../ORM/migrations/20261216_review_alert_email_claim.js";
import { ReviewAlertService } from "../../functions/ReviewSystem/business/service/reviewAlertService.js";
import { ReviewAlertRepository } from "../../functions/ReviewSystem/data/reviewAlertRepository.js";

const alert = { recipient_user_id: "host", property_id: "property", review_id: "review",
  alert_type: "NEW_REVIEW", event_key: "publication-1" };
// Execute actual TypeORM PostgreSQL SQL against SQLite for portable storage tests.
// Bind placeholders, boolean values and SQLite's lack of ADD COLUMN IF NOT EXISTS are adapted.
// A live PostgreSQL/DSQL migration is not run here.
const driver = `const { DatabaseSync } = require('node:sqlite');
  const [file, sql, values, mode] = JSON.parse(process.argv[1]);
  const db = new DatabaseSync(file, { timeout: 5000 });
  db.exec('PRAGMA busy_timeout = 5000');
  db.function('GREATEST', (a, b) => Math.max(a, b));
  const result = mode === 'ddl' ? db.exec(sql) : mode === 'rows'
    ? db.prepare(sql.replace(/\\$\\d+/g, '?')).all(...values.map(value => typeof value === "boolean" ? Number(value) : value))
    : db.prepare(sql.replace(/\\$\\d+/g, '?')).run(...values.map(value => typeof value === "boolean" ? Number(value) : value));
  console.log(JSON.stringify(result ?? null)); db.close();`;

describe("ReviewAlertRepository storage", () => {
  let directory, file, source, repository, rules, queries, ddl;
  const run = (sql, parameters = [], mode = "rows") => JSON.parse(execFileSync(process.execPath,
    ["-e", driver, JSON.stringify([file, sql, parameters, mode])], { encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } }));
  beforeAll(async () => {
    source = new DataSource({ type: "postgres", entities: [Review_Alert] });
    await source.buildMetadatas();
    ddl = [];
    await new CreateReviewAlert20261113().up({ query: async (sql) => ddl.push(sql) });
  });
  beforeEach(async () => {
    directory = mkdtempSync(join(tmpdir(), "review-alert-")); file = join(directory, "alerts.sqlite");
    run(ddl.find((sql) => sql.startsWith("CREATE TABLE IF NOT EXISTS main.")), [], "ddl");
    await new ReviewAlertEmailClaim20261216().up({ query: async sql => { if (sql.includes("main.")) run(sql.replace("ADD COLUMN IF NOT EXISTS", "ADD COLUMN"), [], "ddl"); } });
    queries = [];
    repository = source.getRepository(Review_Alert);
    const original = repository.createQueryBuilder.bind(repository);
    for (const builder of [InsertQueryBuilder, UpdateQueryBuilder]) {
      jest.spyOn(builder.prototype, "execute").mockImplementation(async function () {
        const [sql, parameters] = this.getQueryAndParameters(); queries.push([sql, parameters]);
        if (sql.includes("RETURNING")) return { raw: run(sql, parameters) };
        return { affected: run(sql, parameters, "run").changes };
      });
    }
    jest.spyOn(repository, "find").mockImplementation(async (options) => {
      const [sql, parameters] = original("alert").setFindOptions(options).getQueryAndParameters();
      queries.push([sql, parameters]);
      const rows = run(sql, parameters);
      return rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key.replace(/^alert_/, ""), value])));
    });
    rules = new ReviewAlertRepository({ getDatabase: async () => source, now: () => 1000 });
  });
  afterEach(() => { jest.restoreAllMocks(); rmSync(directory, { recursive: true, force: true }); });

  test("creates unread alerts and preserves them on duplicate insertion", async () => {
    expect(await rules.createAlertIfMissing(alert)).toBe(true);
    const [stored] = await rules.getAlertsForRecipient("host");
    expect(stored).toMatchObject({ ...alert, status: "UNREAD", created_at: 1000, updated_at: 1000 });
    expect(stored.id).toEqual(expect.any(String));
    await rules.updateStatusForRecipient("host", stored.id, "dismiss");
    expect(await rules.createAlertIfMissing({ ...alert, property_id: "changed" })).toBe(false);
    expect(await rules.getAlertsForRecipient("host")).toEqual([]);
    expect(await rules.getAlertsForRecipient("host", { status: "DISMISSED" })).toEqual([{ ...stored, status: "DISMISSED", updated_at: 1001 }]);
  });

  test("same event can belong to different recipients; optional review is null", async () => {
    await rules.createAlertIfMissing(alert);
    await rules.createAlertIfMissing({ ...alert, recipient_user_id: "other", review_id: undefined });
    expect(await rules.getAlertsForRecipient("other")).toMatchObject([{ recipient_user_id: "other", review_id: null }]);
  });

  test.each(["LOW_RATING", "DECLINING_RATING", "RESPONSE_OVERDUE"])("stores alert type %s", async (alert_type) => {
    expect(await rules.createAlertIfMissing({ ...alert, alert_type, review_id: null })).toBe(true);
    expect(await rules.getAlertsForRecipient("host")).toMatchObject([{ alert_type }]);
  });

  test("recipient-scoped status filtering, stable newest-first ordering and pagination", async () => {
    for (let i = 0; i < 4; i++) {
      await rules.createAlertIfMissing({ ...alert, event_key: `event-${i}` });
    }
    const all = await rules.getAlertsForRecipient("host");
    expect(all.map((row) => row.id)).toEqual(all.map((row) => row.id).sort().reverse());
    expect(await rules.getAlertsForRecipient("host", { limit: 2, cursor: { created_at: all[0].created_at, id: all[0].id } })).toEqual(all.slice(1, 3));
    await rules.updateStatusForRecipient("host", all[0].id, "read");
    expect(await rules.getAlertsForRecipient("host", { status: "READ" })).toHaveLength(1);
    expect(await rules.getAlertsForRecipient("other")).toEqual([]);
    rules.now = () => 2000;
    await rules.createAlertIfMissing({ ...alert, event_key: "newer" });
    expect((await rules.getAlertsForRecipient("host"))[0].created_at).toBe(2000);
  });

  test("cursor pages do not skip unread alerts after a row is read and a newer alert arrives", async () => {
    for (let i = 0; i < 4; i++) await rules.createAlertIfMissing({ ...alert, event_key: `page-${i}` });
    const all = await rules.getAlertsForRecipient("host", { status: "UNREAD" });
    jest.spyOn(repository, "count").mockImplementation(async () =>
      run("SELECT COUNT(*) AS count FROM review_alert WHERE recipient_user_id = $1 AND status = 'UNREAD'", ["host"])[0].count);
    const service = new ReviewAlertService({ repository: rules });
    const first = await service.list("host", { status: "UNREAD", limit: "2" });
    expect(first.alerts.map(row => row.id)).toEqual(all.slice(0, 2).map(row => row.id));
    await rules.updateStatusForRecipient("host", first.alerts[0].id, "read");
    rules.now = () => 2000;
    await rules.createAlertIfMissing({ ...alert, event_key: "new-between-pages" });
    const second = await service.list("host", { status: "UNREAD", limit: "2", cursor: first.next_cursor });
    expect(second.alerts.map(row => row.id)).toEqual(all.slice(2).map(row => row.id));
    expect(second.alerts.every(row => row.status === "UNREAD")).toBe(true);
    expect(second.unread_count).toBe(4);
    expect(queries.filter(([sql]) => sql.includes("SELECT")).every(([sql]) => !sql.includes("OFFSET"))).toBe(true);
  });

  test("legacy alerts remain claimed when the email-pending column is installed", async () => {
    run("ALTER TABLE main.review_alert DROP COLUMN email_pending", [], "ddl");
    run("INSERT INTO review_alert (id, recipient_user_id, property_id, alert_type, event_key, status, created_at, updated_at) VALUES ('legacy', 'host', 'property', 'NEW_REVIEW', 'legacy-key', 'UNREAD', 1, 1)", [], "run");
    await new ReviewAlertEmailClaim20261216().up({ query: async sql => {
      if (sql.includes("main.")) run(sql.replace("ADD COLUMN IF NOT EXISTS", "ADD COLUMN"), [], "ddl");
    } });
    expect(run("SELECT email_pending FROM review_alert WHERE id = $1", ["legacy"])[0].email_pending).toBeNull();
    expect(await rules.claimEmailForAlert("host", "legacy-key")).toBe(false);
  });

  test("email migration uses only DSQL-supported ADD COLUMN syntax and nullable metadata", async () => {
    const statements = [];
    const migration = new ReviewAlertEmailClaim20261216();
    const runner = { query: async sql => statements.push(sql) };
    await migration.up(runner);
    expect(statements).toEqual([
      "ALTER TABLE test.review_alert ADD COLUMN IF NOT EXISTS email_pending BOOLEAN;",
      "ALTER TABLE main.review_alert ADD COLUMN IF NOT EXISTS email_pending BOOLEAN;",
    ]);
    expect(migration.transaction).toBe(false);
    expect(Review_Alert.options.columns.email_pending).toEqual({ type: "boolean", nullable: true, select: false });
    statements.length = 0;
    await migration.down(runner);
    expect(statements).toEqual([
      "ALTER TABLE main.review_alert DROP COLUMN IF EXISTS email_pending;",
      "ALTER TABLE test.review_alert DROP COLUMN IF EXISTS email_pending;",
    ]);
    for (const direction of ["up", "down"]) {
      const query = jest.fn();
      await expect(migration[direction]({ isTransactionActive: true, query })).rejects.toThrow("autocommit");
      expect(query).not.toHaveBeenCalled();
    }
  });

  test("email opt-outs are inserted without a pending attempt", async () => {
    await rules.createAlertIfMissing({ ...alert, email_pending: false });
    expect(await rules.claimEmailForAlert("host", alert.event_key)).toBe(false);
    expect(await rules.getAlertsForRecipient("host")).toMatchObject([{ status: "UNREAD" }]);
    await expect(rules.createAlertIfMissing({ ...alert, email_pending: null })).rejects.toThrow();
  });

  test("status UPDATE RETURNING supplies scoped results and preserves idempotent state", async () => {
    await rules.createAlertIfMissing(alert);
    const [stored] = await rules.getAlertsForRecipient("host");
    expect(await rules.updateStatusForRecipient("other", stored.id, "read")).toBeNull();
    expect(await rules.updateStatusForRecipient("host", stored.id, "read")).toMatchObject({ id: stored.id, status: "READ", updated_at: 1001 });
    expect(await rules.updateStatusForRecipient("host", stored.id, "read")).toBeNull();
    expect(await rules.updateStatusForRecipient("host", stored.id, "dismiss")).toMatchObject({ id: stored.id, status: "DISMISSED", updated_at: 1002 });
    expect(await rules.updateStatusForRecipient("host", stored.id, "read")).toBeNull();
    expect(await rules.getAlertsForRecipient("host", { status: "DISMISSED" })).toMatchObject([{ updated_at: 1002 }]);
    expect(queries.filter(([sql]) => sql.startsWith("UPDATE") && sql.includes("RETURNING"))).toHaveLength(5);
  });

  test("email claims are independent, recipient scoped and atomic on replay", async () => {
    await rules.createAlertIfMissing(alert);
    expect(await rules.claimEmailForAlert("other", alert.event_key)).toBe(false);
    const claims = await Promise.all([rules.claimEmailForAlert("host", alert.event_key), rules.claimEmailForAlert("host", alert.event_key)]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(await rules.getAlertsForRecipient("host")).toMatchObject([{ status: "UNREAD" }]);
  });

  test("read/dismiss are recipient scoped and dismissed alerts cannot be reopened", async () => {
    await rules.createAlertIfMissing(alert);
    const [{ id }] = await rules.getAlertsForRecipient("host");
    expect(await rules.updateStatusForRecipient("other", id, "read")).toBeNull();
    expect(await rules.updateStatusForRecipient("other", id, "dismiss")).toBeNull();
    expect(await rules.updateStatusForRecipient("host", id, "read")).toMatchObject({ status: "READ" });
    expect(await rules.updateStatusForRecipient("host", id, "read")).toBeNull();
    expect(await rules.updateStatusForRecipient("host", id, "dismiss")).toMatchObject({ status: "DISMISSED" });
    expect(await rules.updateStatusForRecipient("host", id, "dismiss")).toBeNull();
    expect(await rules.updateStatusForRecipient("host", id, "read")).toBeNull();
    expect(await rules.updateStatusForRecipient("host", "missing", "dismiss")).toBeNull();
  });

  test("the unique constraint arbitrates concurrent workers using generated INSERT SQL", async () => {
    await rules.createAlertIfMissing(alert);
    const [sql, parameters] = queries[0];
    run("DELETE FROM review_alert", [], "run");
    const script = `const { Worker } = require('node:worker_threads');
      const [file, sql, values] = JSON.parse(process.argv[1]);
      const code = \`const { parentPort, workerData } = require('node:worker_threads');
        const { DatabaseSync } = require('node:sqlite');
        const db = new DatabaseSync(workerData.file, { timeout: 5000 });
        db.exec('PRAGMA busy_timeout = 5000');
        parentPort.postMessage(db.prepare(workerData.sql).all(...workerData.values.map(value => typeof value === "boolean" ? Number(value) : value)).length); db.close();\`;
      Promise.all(Array.from({ length: 8 }, (_, i) => new Promise((resolve, reject) => {
        const worker = new Worker(code, { eval: true, workerData: { file, sql: sql.replace(/\\$\\d+/g, '?'),
          values: values.map((value, index) => index === 0 ? 'worker-' + i : value) } });
        worker.on('message', resolve); worker.on('error', reject);
      }))).then(results => console.log(JSON.stringify(results)));`;
    const results = JSON.parse(execFileSync(process.execPath, ["-e", script, JSON.stringify([file, sql, parameters])],
      { encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } }));
    expect(results.reduce((sum, value) => sum + value, 0)).toBe(1);
    expect(await rules.getAlertsForRecipient("host")).toHaveLength(1);
  });

  test.each([{ status: "INVALID" }, { limit: 0 }, { limit: 101 }, { cursor: { created_at: -1, id: "a" } }, { cursor: { created_at: 1, id: "" } }])(
    "rejects invalid list options %j", async (options) => {
      await expect(rules.getAlertsForRecipient("host", options)).rejects.toThrow();
    });
  test("validates identity, event key and type before storage", async () => {
    for (const changes of [{ recipient_user_id: "" }, { property_id: null }, { event_key: "x".repeat(256) },
      { alert_type: "INVALID" }, { review_id: "" }]) {
      await expect(rules.createAlertIfMissing({ ...alert, ...changes })).rejects.toThrow();
    }
    await expect(rules.getAlertsForRecipient("")).rejects.toThrow();
    expect(queries).toEqual([]);
  });

  test.each(["40001", "OC001"])("retries %s conflicts but propagates unrelated failures", async (code) => {
    const conflict = Object.assign(new Error("retry"), { driverError: { code } });
    const operation = jest.fn().mockRejectedValueOnce(conflict).mockResolvedValue(true);
    expect(await rules.execute(operation)).toBe(true);
    expect(operation).toHaveBeenCalledTimes(2);
    await expect(rules.execute(() => Promise.reject(conflict))).rejects.toBe(conflict);
    const failure = new Error("outage");
    await expect(rules.execute(() => Promise.reject(failure))).rejects.toBe(failure);
  });

  test("migration and metadata declare uniqueness, indexes, lengths and reversible schema creation", async () => {
    expect(Tables).toContain(Review_Alert);
    expect(ddl).toHaveLength(8);
    for (const schema of ["main", "test"]) {
      expect(ddl.join("\n")).toContain(`${schema}.review_alert`);
    }
    expect(ddl.join("\n")).toContain("UNIQUE (recipient_user_id, event_key)");
    expect(Review_Alert.options.uniques[0].columns).toEqual(["recipient_user_id", "event_key"]);
    expect(Review_Alert.options.indices).toHaveLength(3);
    expect(Review_Alert.options.columns.event_key.length).toBe(255);
    expect(Review_Alert.options.columns.created_at.transformer.from("1000")).toBe(1000);
    const query = jest.fn(); await new CreateReviewAlert20261113().down({ query });
    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      "DROP TABLE IF EXISTS main.review_alert;", "DROP TABLE IF EXISTS test.review_alert;",
    ]);
  });

  test.each([undefined, "localhost", "cluster.dsql.us-east-1.on.aws"])(
    "migration submits asynchronous indexes regardless of host %p", async (host) => {
    const runner = { ...(host ? { connection: { options: { host } } } : {}),
      query: jest.fn(async (sql) => {
        if (sql.startsWith("CREATE TABLE")) return [];
        if (sql.startsWith("CREATE INDEX ASYNC IF NOT EXISTS")) return [{ job_id: "job" }];
        throw new Error("Unexpected migration SQL: " + sql);
      }) };
    await new CreateReviewAlert20261113().up(runner);
    expect(runner.query).toHaveBeenCalledTimes(8);
    const indexes = runner.query.mock.calls.filter(([sql]) => sql.startsWith("CREATE INDEX ASYNC"));
    expect(indexes).toHaveLength(6);
    expect(indexes.every(([sql]) => !sql.includes("DESC"))).toBe(true);
  });
});
