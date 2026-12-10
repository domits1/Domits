import { describe, expect, jest, test } from "@jest/globals";
import { SiteMinderFullSync } from "../../functions/SiteMinder-Integration/business/siteMinderFullSync.js";

const setup = ({ linked = ["villa-1", "villa-2"] } = {}) => {
  const queue = {
    listLinkedVillas: jest.fn(async () => linked),
    add: jest.fn(async (villaId) => linked.includes(villaId)),
    linkAndAdd: jest.fn(async () => true),
  };
  const logger = { error: jest.fn() };
  return { queue, logger, fullSync: new SiteMinderFullSync({ queue, logger, now: () => Date.UTC(2027, 2, 1, 23, 30) }) };
};

describe("SiteMinderFullSync", () => {
  test("queues today and the 749 nights after it, the furthest SiteMinder takes", async () => {
    const { fullSync, queue } = setup();

    await expect(fullSync.queueVilla("villa-1")).resolves.toBe(true);

    expect(queue.add).toHaveBeenCalledWith("villa-1", { dateFrom: "2027-03-01", dateTo: "2029-03-19" });
    expect((Date.parse("2029-03-19") - Date.parse("2027-03-01")) / 86_400_000 + 1).toBe(750);
  });

  test("links a room type together with the same nights as a full sync", async () => {
    const { fullSync, queue } = setup();
    const roomType = { domitsPropertyId: "villa-1", externalRoomTypeId: "ROOM-1", status: "ACTIVE" };

    await expect(fullSync.linkVilla(roomType)).resolves.toBe(true);

    expect(queue.linkAndAdd).toHaveBeenCalledWith(roomType, { dateFrom: "2027-03-01", dateTo: "2029-03-19" });
  });

  test("queues one villa and answers the counts", async () => {
    const { fullSync, queue } = setup();

    await expect(fullSync.run({ domitsPropertyId: " villa-2 " })).resolves.toEqual({ villas: 1, queued: 1, failed: [] });

    expect(queue.add.mock.calls.map(([villaId]) => villaId)).toEqual(["villa-2"]);
    expect(queue.listLinkedVillas).not.toHaveBeenCalled();
  });

  test("queues every linked villa when asked for all", async () => {
    const { fullSync, queue } = setup();

    await expect(fullSync.run({ domitsPropertyId: "all" })).resolves.toEqual({ villas: 2, queued: 2, failed: [] });

    expect(queue.add.mock.calls.map(([villaId]) => villaId)).toEqual(["villa-1", "villa-2"]);
  });

  test("goes on with the next villa when one cannot be queued, and names it, so only that one is run again", async () => {
    const { fullSync, logger, queue } = setup({ linked: ["villa-1", "villa-2", "villa-3"] });
    queue.add.mockRejectedValueOnce(new Error("database down"));

    await expect(fullSync.run({ domitsPropertyId: "all" })).resolves.toEqual({ villas: 3, queued: 2, failed: ["villa-1"] });

    expect(queue.add.mock.calls.map(([villaId]) => villaId)).toEqual(["villa-1", "villa-2", "villa-3"]);
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('"domitsPropertyId":"villa-1"'));
  });

  test("counts a villa that is not linked as not queued", async () => {
    const { fullSync } = setup();

    await expect(fullSync.run({ domitsPropertyId: "villa-9" })).resolves.toEqual({ villas: 1, queued: 0, failed: [] });
  });

  test.each([[undefined], [null], [""], ["  "], [7]])("never syncs every villa by accident when the villa is %p", async (domitsPropertyId) => {
    const { fullSync, queue } = setup();

    await expect(fullSync.run({ domitsPropertyId })).rejects.toThrow('full-sync needs a domitsPropertyId, or "all"');
    expect(queue.add).not.toHaveBeenCalled();
    expect(queue.listLinkedVillas).not.toHaveBeenCalled();
  });
});
