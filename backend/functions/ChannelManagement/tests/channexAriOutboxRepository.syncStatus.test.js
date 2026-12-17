jest.mock("../../.shared/integrations/ORM/index.js", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

import ChannexAriOutboxRepository from "../../.shared/channelManagement/repositories/channexAriOutboxRepository.js";
import { mockClient } from "./support/outboxTestSupport.js";

// The Sync status card (#4294): what was last sent, what is still waiting, and the recent outcomes of one listing.
describe("ChannexAriOutboxRepository.syncSummary", () => {
  test("reads the newest sent change and the waiting rows of that one listing", async () => {
    const client = mockClient([{ lastsentat: "1750000000000", waitingcount: "3" }]);

    await expect(new ChannexAriOutboxRepository().syncSummary("listing-1")).resolves.toEqual({
      lastSentAt: 1750000000000,
      waitingCount: 3,
    });

    const [sql, params] = client.query.mock.calls[0];
    expect(sql).toMatch(/max\(CASE WHEN status = \$2 THEN updatedat END\)/);
    expect(sql).toMatch(/count\(CASE WHEN status IN \(\$3, \$4\) THEN 1 END\)/);
    expect(sql).toMatch(/WHERE domitspropertyid = \$1/);
    // Naming the statuses lets the (status, domitspropertyid, createdat) index find the listing's rows.
    expect(sql).toMatch(/AND status IN \(\$2, \$3, \$4\)/);
    expect(params).toEqual(["listing-1", "PROCESSED", "PENDING", "PROCESSING"]);
  });

  // Sent rows are cleaned up after 30 days, so a quiet listing has nothing to show.
  test("a listing with nothing sent has no last sent time", async () => {
    mockClient([{ lastsentat: null, waitingcount: "0" }]);

    await expect(new ChannexAriOutboxRepository().syncSummary("listing-1")).resolves.toEqual({
      lastSentAt: null,
      waitingCount: 0,
    });
  });
});

describe("ChannexAriOutboxRepository.listRecentOutcomes", () => {
  test("reads the listing's failed and sent rows since a time, newest first and bounded", async () => {
    const client = mockClient([
      {
        status: "FAILED",
        kind: "CHANGE",
        changetypes: "rates,restrictions",
        datefrom: "20270103",
        dateto: "20270105",
        failurereason: "CHANNEX_WARNING",
        updatedat: "1750000000000",
      },
    ]);

    const rows = await new ChannexAriOutboxRepository().listRecentOutcomes("listing-1", { since: 1000 });

    expect(rows).toEqual([
      {
        status: "FAILED",
        kind: "CHANGE",
        changeTypes: ["rates", "restrictions"],
        dateFrom: 20270103,
        dateTo: 20270105,
        failureReason: "CHANNEX_WARNING",
        updatedAt: 1750000000000,
      },
    ]);
    const [sql, params] = client.query.mock.calls[0];
    expect(sql).toMatch(/WHERE domitspropertyid = \$1/);
    expect(sql).toMatch(/status IN \(\$2, \$3\)/);
    expect(sql).toMatch(/updatedat >= \$4/);
    expect(sql).toMatch(/ORDER BY updatedat DESC/);
    expect(sql).toMatch(/LIMIT 500/);
    expect(params).toEqual(["listing-1", "FAILED", "PROCESSED", 1000]);
  });
});

describe("ChannexAriOutboxRepository.listFullSyncRows", () => {
  test("reads the listing's full sync rows, newest first and bounded", async () => {
    const client = mockClient([]);

    await expect(new ChannexAriOutboxRepository().listFullSyncRows("listing-1")).resolves.toEqual([]);

    const [sql, params] = client.query.mock.calls[0];
    expect(sql).toMatch(/WHERE domitspropertyid = \$1/);
    expect(sql).toMatch(/kind = \$2/);
    // Every status, named, so the (status, domitspropertyid, createdat) index is used.
    expect(sql).toMatch(/status IN \(\$3, \$4, \$5, \$6, \$7\)/);
    expect(sql).toMatch(/ORDER BY updatedat DESC/);
    expect(sql).toMatch(/LIMIT 30/);
    expect(params).toEqual(["listing-1", "FULL_SYNC", "PENDING", "PROCESSING", "PROCESSED", "SKIPPED", "FAILED"]);
  });
});
