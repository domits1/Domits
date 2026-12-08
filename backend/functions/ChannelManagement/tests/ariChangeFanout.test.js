jest.mock("../../.shared/integrations/ORM/index.js", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

import AriChangeFanout from "../../.shared/channelManagement/services/ariChangeFanout.js";
import ChannexAriOutboxWriter from "../../.shared/channelManagement/services/channexAriOutboxWriter.js";
import SiteMinderAriOutboxWriter from "../../.shared/channelManagement/services/siteMinderAriOutboxWriter.js";

const manager = { name: "transaction manager" };

const change = {
  domitsPropertyId: "villa-1",
  changeTypes: ["availability"],
  dateFrom: "2026-12-05",
  dateTo: "2026-12-08",
  source: "BOOKING",
};

const buildFanout = ({ channex = jest.fn().mockResolvedValue(true), siteMinder = jest.fn().mockResolvedValue(false) } = {}) => {
  const calls = [];
  const channexWriter = {
    enqueueChannexAriChange: jest.fn(async (...args) => {
      calls.push("channex");
      return channex(...args);
    }),
  };
  const siteMinderWriter = {
    enqueueAriChange: jest.fn(async (...args) => {
      calls.push("siteMinder");
      return siteMinder(...args);
    }),
  };
  return { calls, channexWriter, siteMinderWriter, fanout: new AriChangeFanout({ channexWriter, siteMinderWriter }) };
};

describe("AriChangeFanout.enqueueAriChange", () => {
  test("hands the same change and transaction to the Channex writer, then to the SiteMinder writer", async () => {
    const { calls, channexWriter, siteMinderWriter, fanout } = buildFanout();

    await expect(fanout.enqueueAriChange(manager, change)).resolves.toEqual({ channex: true, siteMinder: false });

    expect(calls).toEqual(["channex", "siteMinder"]);
    expect(channexWriter.enqueueChannexAriChange).toHaveBeenCalledWith(manager, change);
    expect(siteMinderWriter.enqueueAriChange).toHaveBeenCalledWith(manager, change);
  });

  test.each([
    [["stopSell"], []],
    [["restrictions", "stopSell"], ["restrictions"]],
  ])("keeps a stop sell in %j from the Channex writer, which already gets it as a restriction", async (changeTypes, channexTypes) => {
    const { channexWriter, siteMinderWriter, fanout } = buildFanout();

    await fanout.enqueueAriChange(manager, { ...change, changeTypes });

    expect(channexWriter.enqueueChannexAriChange).toHaveBeenCalledWith(manager, { ...change, changeTypes: channexTypes });
    expect(siteMinderWriter.enqueueAriChange).toHaveBeenCalledWith(manager, { ...change, changeTypes });
  });

  test("writes no Channex row for only a stop sell, even for a villa on Channex", async () => {
    const outbox = { insert: jest.fn() };
    const channexWriter = new ChannexAriOutboxWriter({ outbox });
    const { siteMinderWriter } = buildFanout();

    const fanout = new AriChangeFanout({ channexWriter, siteMinderWriter });
    await expect(fanout.enqueueAriChange(manager, { ...change, changeTypes: ["stopSell"] })).resolves.toMatchObject({ channex: false });

    expect(outbox.insert).not.toHaveBeenCalled();
  });

  test("stops before SiteMinder and passes the error on when the Channex writer fails, so the caller's transaction rolls back", async () => {
    const failure = new Error("channex outbox insert failed");
    const { siteMinderWriter, fanout } = buildFanout({ channex: jest.fn().mockRejectedValue(failure) });

    await expect(fanout.enqueueAriChange(manager, change)).rejects.toBe(failure);
    expect(siteMinderWriter.enqueueAriChange).not.toHaveBeenCalled();
  });

  test("passes the error on when the SiteMinder writer fails, so the Channex row rolls back with it", async () => {
    const failure = new Error("siteminder outbox insert failed");
    const { fanout } = buildFanout({ siteMinder: jest.fn().mockRejectedValue(failure) });

    await expect(fanout.enqueueAriChange(manager, change)).rejects.toBe(failure);
  });

  test("builds the real Channex and SiteMinder writers by default", () => {
    const fanout = new AriChangeFanout();

    expect(fanout.channexWriter).toBeInstanceOf(ChannexAriOutboxWriter);
    expect(fanout.siteMinderWriter).toBeInstanceOf(SiteMinderAriOutboxWriter);
  });
});
