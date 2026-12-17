import { describe, expect, jest, test } from "@jest/globals";
import { ChannelIntegrationAccount } from "database/models/unified/integrations/ChannelIntegrationAccount";

const mockClient = {};

jest.mock("../../functions/.shared/integrations/ORM/index.js", () => ({
  __esModule: true,
  default: { getInstance: jest.fn(async () => mockClient) },
}));

const { SiteMinderFullSyncRepository } = require("../../functions/SiteMinder-Integration/data/siteMinderFullSyncRepository.js");

describe("SiteMinderFullSyncRepository", () => {
  test("writes the nights of a villa as an availability change inside a transaction", async () => {
    const manager = {};
    mockClient.transaction = jest.fn((work) => work(manager));
    const writer = { enqueueAriChange: jest.fn(async () => true) };

    const queued = await new SiteMinderFullSyncRepository({ writer }).add("villa-1", { dateFrom: "2027-03-01", dateTo: "2029-03-19" });

    expect(queued).toBe(true);
    expect(writer.enqueueAriChange).toHaveBeenCalledWith(manager, {
      domitsPropertyId: "villa-1",
      changeTypes: ["availability"],
      dateFrom: "2027-03-01",
      dateTo: "2029-03-19",
      source: "GO_LIVE",
    });
  });

  test("links the room type before it queues the nights, in one transaction, so a failed queue leaves the villa unlinked", async () => {
    const manager = {};
    mockClient.transaction = jest.fn((work) => work(manager));
    const roomTypes = { upsert: jest.fn(async () => ({})) };
    const writer = { enqueueAriChange: jest.fn(async () => Promise.reject(new Error("database down"))) };
    const roomType = { integrationAccountId: "sm-account", domitsPropertyId: "villa-1", externalPropertyId: "HOTEL-1", externalRoomTypeId: "ROOM-1", status: "ACTIVE" };

    await expect(
      new SiteMinderFullSyncRepository({ writer, roomTypes }).linkAndAdd(roomType, { dateFrom: "2027-03-01", dateTo: "2029-03-19" })
    ).rejects.toThrow("database down");

    expect(mockClient.transaction).toHaveBeenCalledTimes(1);
    expect(roomTypes.upsert).toHaveBeenCalledWith(roomType, { manager });
    expect(writer.enqueueAriChange).toHaveBeenCalledWith(manager, expect.objectContaining({ domitsPropertyId: "villa-1", source: "GO_LIVE" }));
    expect(roomTypes.upsert.mock.invocationCallOrder[0]).toBeLessThan(writer.enqueueAriChange.mock.invocationCallOrder[0]);
  });

  test("lists every villa with an active SiteMinder room type once", async () => {
    const builder = {
      select: jest.fn().mockReturnThis(),
      innerJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany: jest.fn(async () => [{ domitsPropertyId: "villa-1" }, { domitsPropertyId: "villa-2" }, { domitsPropertyId: "villa-1" }]),
    };
    mockClient.getRepository = jest.fn(() => ({ createQueryBuilder: jest.fn(() => builder) }));

    await expect(new SiteMinderFullSyncRepository({ writer: {} }).listLinkedVillas()).resolves.toEqual(["villa-1", "villa-2"]);

    expect(builder.innerJoin).toHaveBeenCalledWith(ChannelIntegrationAccount, "a", "a.id = r.integrationAccountId");
    expect(builder.where).toHaveBeenCalledWith("UPPER(r.status) = :s", { s: "ACTIVE" });
    expect(builder.andWhere).toHaveBeenCalledWith("UPPER(a.channel) = :c", { c: "SITEMINDER" });
  });
});
