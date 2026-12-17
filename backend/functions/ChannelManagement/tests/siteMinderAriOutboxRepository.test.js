jest.mock("../../.shared/integrations/ORM/index.js", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

import { SiteMinderAriOutbox } from "database/models/channelManagement/SiteMinderAriOutbox";
import SiteMinderAriOutboxRepository from "../../.shared/channelManagement/repositories/siteMinderAriOutboxRepository.js";

const NOW = 1_796_000_000_000;

const buildManager = () => {
  const builder = {
    insert: jest.fn().mockReturnThis(),
    into: jest.fn().mockReturnThis(),
    values: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue(undefined),
  };
  return { builder, createQueryBuilder: jest.fn(() => builder) };
};

const row = (overrides = {}) => ({
  domitsPropertyId: "villa-1",
  dateFrom: 20261205,
  dateTo: 20261208,
  source: "CALENDAR",
  now: NOW,
  ...overrides,
});

describe("SiteMinderAriOutboxRepository.insert", () => {
  test("inserts a PENDING row with no attempts through the caller's manager", async () => {
    const manager = buildManager();

    await new SiteMinderAriOutboxRepository().insert(manager, row());

    expect(manager.builder.into).toHaveBeenCalledWith(SiteMinderAriOutbox);
    expect(manager.builder.values).toHaveBeenCalledWith({
      domitsPropertyId: "villa-1",
      dateFrom: 20261205,
      dateTo: 20261208,
      source: "CALENDAR",
      status: "PENDING",
      attemptCount: 0,
      nextAttemptAt: null,
      failureReason: null,
      createdAt: NOW,
      updatedAt: NOW,
      processedAt: null,
    });
    expect(manager.builder.execute).toHaveBeenCalledTimes(1);
  });

  test.each([
    ["an empty villa id", { domitsPropertyId: " " }, "domitsPropertyId is required."],
    ["a date that is not YYYYMMDD", { dateFrom: 2026125 }, "dateFrom must be an integer date in YYYYMMDD form."],
    ["a date as a string", { dateTo: "20261208" }, "dateTo must be an integer date in YYYYMMDD form."],
    ["an end before the start", { dateFrom: 20261209 }, "dateTo must not be before dateFrom."],
    ["an unknown source", { source: "SOMEWHERE" }, "source must be one of the ARI change sources."],
  ])("refuses %s before it writes anything", async (_label, overrides, message) => {
    const manager = buildManager();

    await expect(new SiteMinderAriOutboxRepository().insert(manager, row(overrides))).rejects.toThrow(message);
    expect(manager.createQueryBuilder).not.toHaveBeenCalled();
  });
});
