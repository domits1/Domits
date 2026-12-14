jest.mock("../../.shared/integrations/ORM/index.js", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

import ChannexAriOutboxRepository, {
  claimableRowSql,
} from "../../.shared/channelManagement/repositories/channexAriOutboxRepository.js";
import { CHANNEX_ARI_CHANGE_TYPE } from "../../.shared/channelManagement/utils/channexAriOutboxConstants.js";
import { NOW, mockClient } from "./support/outboxTestSupport.js";

const RUN_STARTED_AT = NOW - 1_000;
const claimed = (overrides = {}) => ({
  id: "row-1",
  domitspropertyid: "property-1",
  kind: "CHANGE",
  changetypes: "availability,rates",
  datefrom: 20261101,
  dateto: 20261105,
  source: "CALENDAR",
  attemptcount: 1,
  ...overrides,
});

describe("ChannexAriOutboxRepository.claim", () => {
  test("returns the claimed rows in camelCase, with the change types as a list", async () => {
    mockClient([claimed()]);

    const rows = await new ChannexAriOutboxRepository().claim("property-1", { now: NOW, runStartedAt: RUN_STARTED_AT });

    expect(rows).toEqual([
      {
        id: "row-1",
        domitsPropertyId: "property-1",
        kind: "CHANGE",
        changeTypes: ["availability", "rates"],
        dateFrom: 20261101,
        dateTo: 20261105,
        source: "CALENDAR",
        attemptCount: 1,
      },
    ]);
  });

  test("claims only this property's PENDING rows that predate the run and are not in back-off", async () => {
    const client = mockClient();

    await new ChannexAriOutboxRepository().claim("property-1", { now: NOW, runStartedAt: RUN_STARTED_AT });

    const [sql, params] = client.query.mock.calls[0];
    expect(sql).toContain("UPDATE main.channex_ari_outbox");
    expect(sql).toContain("attemptcount = attemptcount + 1");
    expect(sql).toContain("target.createdat <= $5");
    expect(sql).toContain("RETURNING");
    expect(sql).toContain(claimableRowSql("main.channex_ari_outbox", { pending: "$4", now: "$2" }));
    expect(params).toEqual(["PROCESSING", NOW, "property-1", "PENDING", RUN_STARTED_AT, 500]);
  });

  // #3927: Aurora DSQL refuses more than 3,000 changed rows in one transaction; without a cap a very
  // large backlog for one listing would fail every run and never drain.
  test("claims at most 500 rows per run, the oldest first", async () => {
    const client = mockClient();

    await new ChannexAriOutboxRepository().claim("property-1", { now: NOW, runStartedAt: RUN_STARTED_AT });

    const [sql, params] = client.query.mock.calls[0];
    expect(sql).toMatch(/target\.id IN \(\s*SELECT[\s\S]*ORDER BY target\.createdat[\s\S]*LIMIT \$6/);
    expect(params[5]).toBe(500);
  });

  test("passes an explicit batch size through", async () => {
    const client = mockClient();

    await new ChannexAriOutboxRepository().claim("property-1", { now: NOW, runStartedAt: RUN_STARTED_AT, batch: 20 });

    expect(client.query.mock.calls[0][1][5]).toBe(20);
  });

  test("a waiting row only holds back rows of the same call type, matched on whole type names", () => {
    const sql = claimableRowSql("main.channex_ari_outbox", { pending: "$4", now: "$2" });

    expect(sql).toContain("waiting.nextattemptat > $2");
    expect(sql).toContain("',' || target.changetypes || ',' LIKE '%,availability,%'");
    expect(sql).not.toMatch(/LIKE '%availability%'/);
    for (const type of Object.values(CHANNEX_ARI_CHANGE_TYPE)) {
      expect(sql).toContain(`',' || waiting.changetypes || ',' LIKE '%,${type},%'`);
    }
  });

  test("returns an empty list when another run claimed the rows first", async () => {
    mockClient([]);

    await expect(
      new ChannexAriOutboxRepository().claim("property-1", { now: NOW, runStartedAt: RUN_STARTED_AT })
    ).resolves.toEqual([]);
  });
});

describe("ChannexAriOutboxRepository.recoverStaleProcessing", () => {
  test("puts PROCESSING rows untouched for the stale window back to PENDING", async () => {
    const client = mockClient([{ id: "row-9" }, { id: "row-10" }]);

    const recovered = await new ChannexAriOutboxRepository().recoverStaleProcessing({ now: NOW });

    const [sql, params] = client.query.mock.calls[0];
    expect(sql).toContain("UPDATE main.channex_ari_outbox");
    expect(params).toEqual(["PENDING", NOW, "PROCESSING", NOW - 300_000, 1_000]);
    expect(recovered).toBe(2);
  });

  test("recovers at most 1,000 rows per run; the rest follow in the next run", async () => {
    const client = mockClient([]);

    await new ChannexAriOutboxRepository().recoverStaleProcessing({ now: NOW, batch: 1_000 });

    const [sql, params] = client.query.mock.calls[0];
    expect(sql).toMatch(/id IN \(\s*SELECT[\s\S]*LIMIT \$5/);
    expect(params[4]).toBe(1_000);
  });

  test("reports zero when there is nothing stale", async () => {
    mockClient([]);

    await expect(new ChannexAriOutboxRepository().recoverStaleProcessing({ now: NOW })).resolves.toBe(0);
  });
});
