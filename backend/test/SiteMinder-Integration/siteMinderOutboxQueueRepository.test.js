import { beforeEach, describe, expect, jest, test } from "@jest/globals";

const mockQuery = jest.fn();
let mockSchema = "main";

jest.mock("../../functions/.shared/integrations/ORM/index.js", () => ({
  __esModule: true,
  default: { getInstance: jest.fn(async () => ({ options: { schema: mockSchema }, query: mockQuery })) },
}));

const { SiteMinderOutboxQueueRepository } = require("../../functions/SiteMinder-Integration/data/siteMinderOutboxQueueRepository.js");

const NOW = 1_796_000_000_000;

const lastQuery = () => {
  const [sql, parameters] = mockQuery.mock.calls.at(-1);
  return { sql: sql.replaceAll(/\s+/g, " ").trim(), parameters };
};

describe("SiteMinderOutboxQueueRepository", () => {
  let queue;

  beforeEach(() => {
    mockSchema = "main";
    mockQuery.mockReset();
    queue = new SiteMinderOutboxQueueRepository();
  });

  test("lists the villas with a row that is due, the one that waits longest first", async () => {
    mockQuery.mockResolvedValue([{ domitspropertyid: "villa-2" }, { domitspropertyid: "villa-1" }]);

    await expect(queue.listDueProperties({ now: NOW, limit: 25 })).resolves.toEqual(["villa-2", "villa-1"]);

    const { sql, parameters } = lastQuery();
    expect(sql).toBe(
      "SELECT domitspropertyid, MIN(createdat) AS oldest FROM main.siteminder_ari_outbox " +
        "WHERE status = $1 AND (nextattemptat IS NULL OR nextattemptat <= $2) " +
        "GROUP BY domitspropertyid ORDER BY oldest ASC LIMIT $3"
    );
    expect(parameters).toEqual(["PENDING", NOW, 25]);
  });

  test("claims the due rows of one villa, the oldest thousand at most, and counts the try", async () => {
    mockQuery.mockResolvedValue([[{ id: "row-1", datefrom: 20270305, dateto: 20270308, attemptcount: "2" }], 1]);

    await expect(queue.claim("villa-1", { now: NOW })).resolves.toEqual([
      { id: "row-1", dateFrom: 20270305, dateTo: 20270308, attemptCount: 2 },
    ]);

    const { sql, parameters } = lastQuery();
    expect(sql).toBe(
      "UPDATE main.siteminder_ari_outbox SET status = $1, attemptcount = attemptcount + 1, updatedat = $2 " +
        "WHERE id IN (SELECT id FROM main.siteminder_ari_outbox " +
        "WHERE domitspropertyid = $3 AND status = $4 AND (nextattemptat IS NULL OR nextattemptat <= $2) " +
        "ORDER BY createdat ASC LIMIT $5) AND status = $4 RETURNING id, datefrom, dateto, attemptcount"
    );
    expect(parameters).toEqual(["PROCESSING", NOW, "villa-1", "PENDING", 1000]);
  });

  test("gives the rows of a crashed run back after the stale limit, a thousand at a time, and lets rows that keep crashing wait", async () => {
    mockQuery.mockResolvedValue([[{ domitspropertyid: "villa-1", attemptcount: "5" }, { domitspropertyid: "villa-2", attemptcount: 1 }], 2]);

    await expect(queue.recoverStale({ now: NOW, staleMs: 300_000, slowDownAfter: 5, slowDownMs: 3_600_000 })).resolves.toEqual([
      { domitsPropertyId: "villa-1", attemptCount: 5 },
      { domitsPropertyId: "villa-2", attemptCount: 1 },
    ]);

    const { sql, parameters } = lastQuery();
    expect(sql).toBe(
      "UPDATE main.siteminder_ari_outbox SET status = $1, updatedat = $2, " +
        "nextattemptat = CASE WHEN attemptcount >= $6 THEN $7::bigint ELSE nextattemptat END " +
        "WHERE id IN (SELECT id FROM main.siteminder_ari_outbox WHERE status = $3 AND updatedat <= $4 LIMIT $5) AND status = $3 " +
        "RETURNING domitspropertyid, attemptcount"
    );
    expect(parameters).toEqual(["PENDING", NOW, "PROCESSING", NOW - 300_000, 1000, 5, NOW + 3_600_000]);
  });

  test.each([
    ["markProcessed", [{ now: NOW }], ["PROCESSED", NOW, null, null, NOW]],
    ["markSkipped", [{ now: NOW, reason: "NOT_LINKED" }], ["SKIPPED", NOW, "NOT_LINKED", null, null]],
    ["markFailed", [{ now: NOW, reason: "SITEMINDER_REFUSED" }], ["FAILED", NOW, "SITEMINDER_REFUSED", null, null]],
    ["retryLater", [{ now: NOW, reason: "SITEMINDER_UNAVAILABLE", nextAttemptAt: NOW + 60_000 }], ["PENDING", NOW, "SITEMINDER_UNAVAILABLE", NOW + 60_000, null]],
  ])("%s only touches rows this run still holds", async (method, [options], values) => {
    mockQuery.mockResolvedValue([[{ id: "row-1" }], 1]);

    await expect(queue[method](["row-1", "row-2"], options)).resolves.toBe(1);

    const { sql, parameters } = lastQuery();
    expect(sql).toBe(
      "UPDATE main.siteminder_ari_outbox SET status = $1, updatedat = $2, failurereason = $3, nextattemptat = $4, " +
        "processedat = COALESCE($5, processedat) WHERE id = ANY($6::uuid[]) AND status = $7 RETURNING id"
    );
    expect(parameters).toEqual([...values, ["row-1", "row-2"], "PROCESSING"]);
  });

  test("sends no update for an empty list of rows", async () => {
    await expect(queue.markProcessed([], { now: NOW })).resolves.toBe(0);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  test("removes sent and skipped rows after 30 days and failed rows after 90 days, a thousand at a time", async () => {
    mockQuery.mockResolvedValue([[{ id: "row-1" }], 1]);

    await expect(queue.cleanup({ now: NOW })).resolves.toBe(1);

    const day = 86_400_000;
    const { sql, parameters } = lastQuery();
    expect(sql).toBe(
      "DELETE FROM main.siteminder_ari_outbox WHERE id IN (SELECT id FROM main.siteminder_ari_outbox " +
        "WHERE (status = ANY($1) AND updatedat <= $2) OR (status = $3 AND updatedat <= $4) LIMIT $5) RETURNING id"
    );
    expect(parameters).toEqual([["PROCESSED", "SKIPPED"], NOW - 30 * day, "FAILED", NOW - 90 * day, 1000]);
  });

  test("uses the schema of the connection, so the test schema never touches main", async () => {
    mockSchema = "test";
    mockQuery.mockResolvedValue([]);

    await queue.listDueProperties({ now: NOW, limit: 25 });

    expect(lastQuery().sql).toContain("FROM test.siteminder_ari_outbox");
  });
});
