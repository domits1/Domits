jest.mock("../../.shared/integrations/ORM/index.js", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

import SiteMinderAriOutboxWriter, {
  isSiteMinderAvailabilityEnabled,
} from "../../.shared/channelManagement/services/siteMinderAriOutboxWriter.js";

const NOW = Date.UTC(2026, 11, 1, 12);

const buildManager = (linkedCount = 1) => {
  const builder = {
    innerJoin: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    getCount: jest.fn().mockResolvedValue(linkedCount),
  };
  return { builder, getRepository: jest.fn(() => ({ createQueryBuilder: jest.fn(() => builder) })) };
};

const buildWriter = ({ enabled = true } = {}) => {
  const outbox = { insert: jest.fn().mockResolvedValue(undefined) };
  return { outbox, writer: new SiteMinderAriOutboxWriter({ outbox, now: () => NOW, isEnabled: () => enabled }) };
};

const change = (overrides = {}) => ({
  domitsPropertyId: "villa-1",
  changeTypes: ["availability"],
  dateFrom: "2026-12-05",
  dateTo: "2026-12-08",
  source: "BOOKING",
  ...overrides,
});

describe("SiteMinderAriOutboxWriter.enqueueAriChange", () => {
  test("writes one availability row with integer dates, using the caller's transaction", async () => {
    const manager = buildManager();
    const { outbox, writer } = buildWriter();

    await expect(writer.enqueueAriChange(manager, change())).resolves.toBe(true);

    expect(outbox.insert).toHaveBeenCalledWith(manager, {
      domitsPropertyId: "villa-1",
      dateFrom: 20261205,
      dateTo: 20261208,
      source: "BOOKING",
      now: NOW,
    });
  });

  test("writes nothing and reads no table while the kill switch is off", async () => {
    const manager = buildManager();
    const { outbox, writer } = buildWriter({ enabled: false });

    await expect(writer.enqueueAriChange(manager, change())).resolves.toBe(false);
    expect(manager.getRepository).not.toHaveBeenCalled();
    expect(outbox.insert).not.toHaveBeenCalled();
  });

  test.each([[["rates"]], [["restrictions"]], [[]]])(
    "writes nothing for a change that opens or closes no night (%j), because SiteMinder only gets availability for now",
    async (changeTypes) => {
      const manager = buildManager();
      const { outbox, writer } = buildWriter();

      await expect(writer.enqueueAriChange(manager, change({ changeTypes }))).resolves.toBe(false);
      expect(manager.getRepository).not.toHaveBeenCalled();
      expect(outbox.insert).not.toHaveBeenCalled();
    }
  );

  test("writes a row for a stop sell, because it closes the night at SiteMinder", async () => {
    const { outbox, writer } = buildWriter();

    await expect(writer.enqueueAriChange(buildManager(), change({ changeTypes: ["stopSell"] }))).resolves.toBe(true);
    expect(outbox.insert).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ dateFrom: 20261205, dateTo: 20261208 }));
  });

  test("writes one row when availability comes together with other types", async () => {
    const { outbox, writer } = buildWriter();

    await writer.enqueueAriChange(buildManager(), change({ changeTypes: ["rates", "availability", "restrictions"] }));

    expect(outbox.insert).toHaveBeenCalledTimes(1);
  });

  test("writes nothing for a villa that is not linked to SiteMinder", async () => {
    const { outbox, writer } = buildWriter();

    await expect(writer.enqueueAriChange(buildManager(0), change())).resolves.toBe(false);
    expect(outbox.insert).not.toHaveBeenCalled();
  });

  test("only counts an active room type on a SiteMinder account, whatever the case of status and channel", async () => {
    const manager = buildManager();
    const { writer } = buildWriter();

    await writer.enqueueAriChange(manager, change());

    expect(manager.builder.innerJoin).toHaveBeenCalledWith(expect.anything(), "a", "a.id = r.integrationAccountId");
    expect(manager.builder.where).toHaveBeenCalledWith("r.domitsPropertyId = :d", { d: "villa-1" });
    expect(manager.builder.andWhere).toHaveBeenCalledWith("UPPER(r.status) = :s", { s: "ACTIVE" });
    expect(manager.builder.andWhere).toHaveBeenCalledWith("UPPER(a.channel) = :c", { c: "SITEMINDER" });
  });

  test("moves a start date in the past up to today", async () => {
    const { outbox, writer } = buildWriter();

    await writer.enqueueAriChange(buildManager(), change({ dateFrom: "2026-11-28", dateTo: "2026-12-03" }));

    expect(outbox.insert).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ dateFrom: 20261201, dateTo: 20261203 })
    );
  });

  test("writes nothing when the whole range is in the past, without reading the mapping", async () => {
    const manager = buildManager();
    const { outbox, writer } = buildWriter();

    await expect(
      writer.enqueueAriChange(manager, change({ dateFrom: "2026-11-20", dateTo: "2026-11-30" }))
    ).resolves.toBe(false);
    expect(manager.getRepository).not.toHaveBeenCalled();
    expect(outbox.insert).not.toHaveBeenCalled();
  });

  test("reads a date with a time part the way the Channex writer does, by its first ten characters", async () => {
    const { outbox, writer } = buildWriter();

    await writer.enqueueAriChange(
      buildManager(),
      change({ dateFrom: "2026-12-05T00:00:00.000Z", dateTo: "2026-12-08T00:00:00.000Z" })
    );

    expect(outbox.insert).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ dateFrom: 20261205, dateTo: 20261208 })
    );
  });

  test.each([
    ["dateFrom", { dateFrom: "05-12-2026" }],
    ["dateTo", { dateTo: undefined }],
  ])("never fails the save of a villa without SiteMinder over an unreadable %s", async (_field, overrides) => {
    const { outbox, writer } = buildWriter();

    await expect(writer.enqueueAriChange(buildManager(0), change(overrides))).resolves.toBe(false);
    expect(outbox.insert).not.toHaveBeenCalled();
  });

  test.each([
    ["dateFrom", { dateFrom: "05-12-2026" }],
    ["dateTo", { dateTo: undefined }],
  ])("refuses an unreadable %s for a villa linked to SiteMinder instead of dropping it", async (_field, overrides) => {
    const { outbox, writer } = buildWriter();

    await expect(writer.enqueueAriChange(buildManager(), change(overrides))).rejects.toThrow(
      "dateFrom and dateTo must be dates in YYYY-MM-DD form."
    );
    expect(outbox.insert).not.toHaveBeenCalled();
  });
});

describe("the switch in the logs", () => {
  const loadFreshWriter = async () => {
    let freshModule;
    await jest.isolateModulesAsync(async () => {
      freshModule = await import("../../.shared/channelManagement/services/siteMinderAriOutboxWriter.js");
    });
    return freshModule.default;
  };

  test.each([
    [{ SITEMINDER_AVAILABILITY_ENABLED: "true" }, true, "true"],
    [{ SITEMINDER_AVAILABILITY_ENABLED: "TRUE" }, false, "TRUE"],
    [{}, false, null],
  ])("logs the switch once per Lambda, with %j read as %p", async (env, enabled, rawValue) => {
    const Writer = await loadFreshWriter();
    const logger = { info: jest.fn() };

    new Writer({ outbox: {}, env, logger });
    new Writer({ outbox: {}, env, logger });

    expect(logger.info).toHaveBeenCalledTimes(1);
    expect(JSON.parse(logger.info.mock.calls[0][0])).toEqual({
      event: "SITEMINDER_AVAILABILITY_SWITCH",
      enabled,
      rawValue,
    });
  });
});

describe("isSiteMinderAvailabilityEnabled", () => {
  test.each([
    [{ SITEMINDER_AVAILABILITY_ENABLED: "true" }, true],
    [{ SITEMINDER_AVAILABILITY_ENABLED: " true " }, true],
    [{ SITEMINDER_AVAILABILITY_ENABLED: "TRUE" }, false],
    [{ SITEMINDER_AVAILABILITY_ENABLED: "false" }, false],
    [{ SITEMINDER_AVAILABILITY_ENABLED: "1" }, false],
    [{}, false],
  ])("reads %j as %p, so only an explicit true turns it on", (env, expected) => {
    expect(isSiteMinderAvailabilityEnabled(env)).toBe(expected);
  });
});
