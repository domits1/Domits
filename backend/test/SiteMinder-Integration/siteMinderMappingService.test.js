import { describe, expect, jest, test } from "@jest/globals";
import { SiteMinderMappingService } from "../../functions/SiteMinder-Integration/business/siteMinderMappingService.js";
import { fakeTables, PMSXTEST1_ROOM_RATES } from "./siteMinderFakeTables.js";

const linkingFullSync = (tables, queued = true) => ({
  linkVilla: jest.fn(async (roomType) => (await tables.roomTypes.upsert(roomType), queued)),
});

const assignHotel = (tables, { id = "account-1", userId = "host-1", hotelCode = "PMSXTEST1", status = "CONNECTED" } = {}) => {
  if (!tables.rows.accounts.some((row) => row.id === id)) {
    tables.rows.accounts.push({ id, userId, channel: "SITEMINDER", externalAccountId: hotelCode, status });
  }
};

const build = ({ roomRates = PMSXTEST1_ROOM_RATES, hostId = "host-1", tables = fakeTables(), logger = { warn: jest.fn() }, fullSync = linkingFullSync(tables), assigned = true } = {}) => {
  const restClient = { getRoomRates: jest.fn(async () => roomRates) };
  const propertyLookup = { getDomitsPropertyContext: jest.fn(async (id) => (id === "missing" ? null : { propertyId: id, hostId })) };
  if (assigned) assignHotel(tables);
  const service = new SiteMinderMappingService({ ...tables, restClient, propertyLookup, fullSync, logger });
  return { service, tables, restClient, logger, fullSync };
};

const sync = (service, overrides = {}) =>
  service.syncRoomType({ userId: "host-1", domitsPropertyId: "property-1", hotelCode: "PMSXTEST1", roomTypeCode: "DORM", ...overrides });

const codes = (rows) => rows.map((row) => `${row.domitsPropertyId}:${row.externalRoomTypeId}${row.externalRatePlanId ? `/${row.externalRatePlanId}` : ""}:${row.status}`);

describe("SiteMinderMappingService.syncRoomType", () => {
  test("links one room type and its rate plans to one Domits property, under the account of the hotel", async () => {
    const { service, tables, restClient } = build();

    const result = await sync(service);

    expect(restClient.getRoomRates).toHaveBeenCalledWith("PMSXTEST1");
    expect(tables.rows.accounts).toEqual([expect.objectContaining({ id: "account-1", externalAccountId: "PMSXTEST1" })]);
    expect(tables.rows.props).toEqual([
      expect.objectContaining({ integrationAccountId: "account-1", domitsPropertyId: "property-1", externalPropertyId: "PMSXTEST1", status: "ACTIVE" }),
    ]);
    expect(codes(tables.rows.roomTypes)).toEqual(["property-1:DORM:ACTIVE"]);
    expect(tables.rows.roomTypes[0].externalRoomTypeName).toBe("Dormitory Room");
    expect(codes(tables.rows.ratePlans)).toEqual(["property-1:DORM/NonRef1:ACTIVE", "property-1:DORM/BAR1:ACTIVE"]);
    expect(result).toEqual({ hotelCode: "PMSXTEST1", roomTypeCode: "DORM", integrationAccountId: "account-1", ratePlans: 2, deactivated: 0, fullSyncQueued: true });
  });

  test("links each room of one hotel to its own Domits property, like one villa per property", async () => {
    const tables = fakeTables();
    const { service } = build({ tables });

    await sync(service);
    await sync(service, { domitsPropertyId: "property-2", roomTypeCode: "FAM" });

    expect(tables.rows.accounts).toHaveLength(1);
    expect(codes(tables.rows.roomTypes)).toEqual(["property-1:DORM:ACTIVE", "property-2:FAM:ACTIVE"]);
    expect(tables.rows.props.map((row) => row.domitsPropertyId)).toEqual(["property-1", "property-2"]);
  });

  test("is safe to run again for the same room and property", async () => {
    const tables = fakeTables();
    const { service } = build({ tables });

    await sync(service);
    const result = await sync(service);

    expect(codes(tables.rows.roomTypes)).toEqual(["property-1:DORM:ACTIVE"]);
    expect(tables.rows.ratePlans).toHaveLength(2);
    expect(result.deactivated).toBe(0);
  });

  test("queues a full sync for a new link, once the villa has only this room type", async () => {
    const tables = fakeTables();
    const seen = [];
    const fullSync = {
      linkVilla: jest.fn(async (roomType) => {
        await tables.roomTypes.upsert(roomType);
        seen.push([roomType.domitsPropertyId, ...codes(tables.rows.roomTypes)]);
        return true;
      }),
    };
    const { service } = build({ tables, fullSync });

    await sync(service);
    await sync(service, { roomTypeCode: "FAM" });

    expect(seen).toEqual([
      ["property-1", "property-1:DORM:ACTIVE"],
      ["property-1", "property-1:DORM:INACTIVE", "property-1:FAM:ACTIVE"],
    ]);
  });

  test("never has two room types active for one villa while it moves, because then its nights are refused", async () => {
    const tables = fakeTables();
    const { service } = build({ tables });
    await sync(service);
    const activeAtOnce = [];
    const { upsert } = tables.roomTypes;
    tables.roomTypes.upsert = async (row) => {
      const saved = await upsert(row);
      activeAtOnce.push(tables.rows.roomTypes.filter(({ status }) => status === "ACTIVE").length);
      return saved;
    };

    await sync(service, { roomTypeCode: "FAM" });

    expect(Math.max(...activeAtOnce)).toBe(1);
  });

  test("queues no second full sync for the same link, because SiteMinder forbids frequent ones", async () => {
    const { service, fullSync } = build();
    await sync(service);

    const again = await sync(service);

    expect(fullSync.linkVilla).toHaveBeenCalledTimes(1);
    expect(again.fullSyncQueued).toBe(false);
  });

  test("links the villa without a full sync while sending availability is switched off", async () => {
    const tables = fakeTables();
    const { service } = build({ tables, fullSync: linkingFullSync(tables, false) });

    await expect(sync(service)).resolves.toMatchObject({ fullSyncQueued: false });
    expect(codes(tables.rows.roomTypes)).toEqual(["property-1:DORM:ACTIVE"]);
  });

  test("links the room type only together with its full sync, so a failed queue leaves it unlinked and linking again queues it", async () => {
    const tables = fakeTables();
    const fullSync = linkingFullSync(tables);
    fullSync.linkVilla.mockRejectedValueOnce(new Error("database down"));
    const { service } = build({ tables, fullSync });

    await expect(sync(service)).rejects.toThrow("database down");
    expect(codes(tables.rows.roomTypes)).toEqual([]);

    await expect(sync(service)).resolves.toMatchObject({ fullSyncQueued: true });
    expect(codes(tables.rows.roomTypes)).toEqual(["property-1:DORM:ACTIVE"]);
  });

  test("links the room type last, so a link that broke halfway still gets its full sync", async () => {
    const tables = fakeTables();
    const { service, fullSync } = build({ tables });
    const { upsert } = tables.ratePlans;
    tables.ratePlans.upsert = jest.fn(upsert).mockRejectedValueOnce(new Error("database down"));

    await expect(sync(service)).rejects.toThrow("database down");
    await sync(service);

    expect(fullSync.linkVilla).toHaveBeenCalledTimes(1);
  });

  test("moves a Domits property to another room and switches the old room and its rate plans off", async () => {
    const tables = fakeTables();
    const { service } = build({ tables });
    await sync(service);

    const result = await sync(service, { roomTypeCode: "FAM" });

    expect(codes(tables.rows.roomTypes)).toEqual(["property-1:DORM:INACTIVE", "property-1:FAM:ACTIVE"]);
    expect(codes(tables.rows.ratePlans)).toEqual([
      "property-1:DORM/NonRef1:INACTIVE",
      "property-1:DORM/BAR1:INACTIVE",
      "property-1:FAM/BAR:ACTIVE",
    ]);
    expect(result.deactivated).toBe(3);
  });

  test("switches off a rate plan that SiteMinder no longer returns for the room", async () => {
    const tables = fakeTables();
    await sync(build({ tables }).service);

    const result = await sync(build({ tables, roomRates: [PMSXTEST1_ROOM_RATES[1]] }).service);

    expect(codes(tables.rows.ratePlans)).toEqual(["property-1:DORM/NonRef1:INACTIVE", "property-1:DORM/BAR1:ACTIVE"]);
    expect(result.deactivated).toBe(1);
  });

  test("refuses a room that is already linked to another Domits property, so one villa never gets two calendars", async () => {
    const tables = fakeTables();
    const { service, restClient } = build({ tables });
    await sync(service);
    restClient.getRoomRates.mockClear();

    await expect(sync(service, { domitsPropertyId: "property-2" })).rejects.toMatchObject({ code: "SITEMINDER_ROOM_TYPE_ALREADY_MAPPED" });
    expect(restClient.getRoomRates).not.toHaveBeenCalled();
    expect(codes(tables.rows.roomTypes)).toEqual(["property-1:DORM:ACTIVE"]);
  });

  test("allows a room again once its old link was switched off", async () => {
    const tables = fakeTables();
    const { service } = build({ tables });
    await sync(service);
    await sync(service, { roomTypeCode: "FAM" });

    await sync(service, { domitsPropertyId: "property-2", roomTypeCode: "DORM" });

    expect(codes(tables.rows.roomTypes)).toContain("property-2:DORM:ACTIVE");
  });

  test("refuses a hotel that is assigned to another host, without calling SiteMinder or writing anything", async () => {
    const tables = fakeTables();
    await sync(build({ tables }).service);
    const { service: otherHost, restClient } = build({ tables, hostId: "host-2" });

    await expect(
      otherHost.syncRoomType({ userId: "host-2", domitsPropertyId: "property-9", hotelCode: "PMSXTEST1", roomTypeCode: "FAM" })
    ).rejects.toMatchObject({ code: "SITEMINDER_HOTEL_NOT_ASSIGNED" });
    expect(restClient.getRoomRates).not.toHaveBeenCalled();
    expect(codes(tables.rows.roomTypes)).toEqual(["property-1:DORM:ACTIVE"]);
  });

  test("refuses a hotel that was never assigned, and creates no account for it", async () => {
    const { service, tables, restClient } = build({ assigned: false });

    await expect(sync(service)).rejects.toMatchObject({ code: "SITEMINDER_HOTEL_NOT_ASSIGNED" });
    expect(restClient.getRoomRates).not.toHaveBeenCalled();
    expect(tables.rows.accounts).toEqual([]);
    expect(tables.rows.props).toEqual([]);
  });

  test("refuses a hotel whose account is no longer connected", async () => {
    const tables = fakeTables();
    assignHotel(tables, { status: "DISCONNECTED" });
    const { service } = build({ tables });

    await expect(sync(service)).rejects.toMatchObject({ code: "SITEMINDER_HOTEL_NOT_ASSIGNED" });
  });

  test("refuses a villa that is already linked in another hotel of the same host, so it never gets two calendars at SiteMinder", async () => {
    const tables = fakeTables();
    const { service, restClient, fullSync } = build({ tables });
    assignHotel(tables, { id: "account-2", hotelCode: "PMSXTEST2" });
    await sync(service);
    restClient.getRoomRates.mockClear();

    await expect(sync(service, { hotelCode: "PMSXTEST2" })).rejects.toMatchObject({ code: "SITEMINDER_PROPERTY_ALREADY_MAPPED" });
    expect(restClient.getRoomRates).not.toHaveBeenCalled();
    expect(fullSync.linkVilla).toHaveBeenCalledTimes(1);
    expect(tables.rows.props.map((row) => row.integrationAccountId)).toEqual(["account-1"]);
  });

  test("still links a villa that is also connected to another channel", async () => {
    const tables = fakeTables();
    tables.rows.accounts.push({ id: "channex-1", userId: "host-1", channel: "CHANNEX", status: "CONNECTED" });
    await tables.props.upsert({ integrationAccountId: "channex-1", domitsPropertyId: "property-1", externalPropertyId: "channex-hotel", status: "ACTIVE" });
    const { service } = build({ tables });

    await expect(sync(service)).resolves.toMatchObject({ hotelCode: "PMSXTEST1" });
  });

  test("refuses a room type that SiteMinder does not have for the hotel", async () => {
    const { service, tables } = build();

    await expect(sync(service, { roomTypeCode: "SUITE" })).rejects.toMatchObject({ code: "SITEMINDER_ROOM_TYPE_NOT_FOUND" });
    expect(tables.rows.props).toEqual([]);
  });

  test("refuses a property the user does not own, without calling SiteMinder", async () => {
    const { service, restClient } = build({ hostId: "someone-else" });

    await expect(sync(service)).rejects.toMatchObject({ code: "SITEMINDER_MAPPING_PROPERTY_NOT_OWNED" });
    expect(restClient.getRoomRates).not.toHaveBeenCalled();
  });

  test("refuses a property that does not exist", async () => {
    const { service } = build();

    await expect(sync(service, { domitsPropertyId: "missing" })).rejects.toMatchObject({ code: "SITEMINDER_MAPPING_PROPERTY_NOT_FOUND" });
  });

  test("logs the hotel code when SiteMinder sends room rates without a roomTypeCode", async () => {
    const { service, logger } = build({ roomRates: [...PMSXTEST1_ROOM_RATES, { ratePlanCode: "BAR" }] });

    await sync(service);

    expect(JSON.parse(logger.warn.mock.calls[0][0])).toMatchObject({ event: "SITEMINDER_ROOM_RATES_SKIPPED", hotelCode: "PMSXTEST1", skipped: 1 });
  });

  test("stores nothing when SiteMinder returns no room rates for the hotel", async () => {
    const { service, tables } = build({ roomRates: [] });

    await expect(sync(service)).rejects.toMatchObject({ code: "SITEMINDER_HOTEL_HAS_NO_ROOM_RATES" });
    expect(tables.rows.props).toEqual([]);
  });

  test.each([
    ["userId", { userId: "" }],
    ["domitsPropertyId", { domitsPropertyId: " " }],
    ["hotelCode", { hotelCode: undefined }],
    ["roomTypeCode", { roomTypeCode: "" }],
  ])("refuses an empty %s", async (label, overrides) => {
    const { service } = build();

    await expect(sync(service, overrides)).rejects.toThrow(`${label} is required`);
  });
});
