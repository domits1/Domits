import { describe, expect, jest, test } from "@jest/globals";
import { SiteMinderHotelOverview } from "../../functions/SiteMinder-Integration/business/siteMinderHotelOverview.js";
import { SiteMinderApiError } from "../../functions/SiteMinder-Integration/data/siteMinderRestClient.js";
import { fakeTables, PMSXTEST1_ROOM_RATES } from "./siteMinderFakeTables.js";

const account = (overrides = {}) => ({
  id: "account-1",
  userId: "host-1",
  channel: "SITEMINDER",
  externalAccountId: "PMSXTEST1",
  status: "CONNECTED",
  ...overrides,
});

const SECOND_HOTEL = account({ id: "account-2", externalAccountId: "PMSXTEST2" });

const build = ({ accounts = [account()], getRoomRates = async () => PMSXTEST1_ROOM_RATES } = {}) => {
  const tables = fakeTables();
  tables.rows.accounts.push(...accounts);
  const restClient = { getRoomRates: jest.fn(getRoomRates) };
  const logger = { warn: jest.fn() };
  const overview = new SiteMinderHotelOverview({ accounts: tables.accounts, roomTypes: tables.roomTypes, restClient, logger });
  return { overview, tables, restClient, logger };
};

const linkRoom = (tables, overrides = {}) =>
  tables.roomTypes.upsert({
    integrationAccountId: "account-1",
    domitsPropertyId: "villa-1",
    externalPropertyId: "PMSXTEST1",
    externalRoomTypeId: "DORM",
    status: "ACTIVE",
    ...overrides,
  });

describe("SiteMinderHotelOverview.list", () => {
  test("gives each room type of the host's hotel with the villa it is linked to", async () => {
    const { overview, tables } = build();
    await linkRoom(tables);

    expect(await overview.list({ userId: "host-1" })).toEqual({
      hotels: [
        {
          hotelCode: "PMSXTEST1",
          rooms: [
            { roomTypeCode: "DORM", roomTypeName: "Dormitory Room", domitsPropertyIds: ["villa-1"], inSiteMinder: true },
            { roomTypeCode: "FAM", roomTypeName: "Family Room", domitsPropertyIds: [], inSiteMinder: true },
          ],
          roomsError: null,
        },
      ],
    });
  });

  test("shows a room as free once its link was switched off", async () => {
    const { overview, tables } = build();
    await linkRoom(tables, { status: "INACTIVE" });

    const { hotels } = await overview.list({ userId: "host-1" });

    expect(hotels[0].rooms.map((room) => room.domitsPropertyIds)).toEqual([[], []]);
  });

  test("shows every villa of a room, so two villas on one room do not look like one", async () => {
    const { overview, tables } = build();
    await linkRoom(tables);
    await linkRoom(tables, { domitsPropertyId: "villa-2" });

    const { hotels } = await overview.list({ userId: "host-1" });

    expect(hotels[0].rooms[0].domitsPropertyIds).toEqual(["villa-1", "villa-2"]);
  });

  test("still shows a room that is linked but SiteMinder no longer returns, with the name that was saved", async () => {
    const { overview, tables } = build();
    await linkRoom(tables, { externalRoomTypeId: "OLD", externalRoomTypeName: "Old Suite", domitsPropertyId: "villa-3" });

    const { hotels } = await overview.list({ userId: "host-1" });

    expect(hotels[0].rooms).toContainEqual({ roomTypeCode: "OLD", roomTypeName: "Old Suite", domitsPropertyIds: ["villa-3"], inSiteMinder: false });
    expect(hotels[0].rooms).toHaveLength(3);
  });

  test("does not list a room that is only known from a switched-off link", async () => {
    const { overview, tables } = build();
    await linkRoom(tables, { externalRoomTypeId: "OLD", status: "INACTIVE" });

    const { hotels } = await overview.list({ userId: "host-1" });

    expect(hotels[0].rooms.map((room) => room.roomTypeCode)).toEqual(["DORM", "FAM"]);
  });

  test.each([
    ["of another host", { userId: "host-2" }],
    ["of another channel", { channel: "CHANNEX" }],
    ["that is disconnected", { status: "DISCONNECTED" }],
  ])("leaves out an account %s and does not ask SiteMinder for it", async (_, overrides) => {
    const { overview, restClient } = build({ accounts: [account(overrides)] });

    expect(await overview.list({ userId: "host-1" })).toEqual({ hotels: [] });
    expect(restClient.getRoomRates).not.toHaveBeenCalled();
  });

  test("marks only the hotel SiteMinder does not answer for, and still loads the other one", async () => {
    const { overview, logger } = build({
      accounts: [account(), SECOND_HOTEL],
      getRoomRates: async (hotelCode) => {
        if (hotelCode === "PMSXTEST1") throw new SiteMinderApiError(null, "SiteMinder did not answer within 10000 ms", { traceToken: "trace-1" });
        return PMSXTEST1_ROOM_RATES;
      },
    });

    const { hotels } = await overview.list({ userId: "host-1" });

    expect(hotels[0]).toEqual({ hotelCode: "PMSXTEST1", rooms: [], roomsError: "SITEMINDER_UNAVAILABLE" });
    expect(hotels[1]).toMatchObject({ hotelCode: "PMSXTEST2", roomsError: null });
    expect(hotels[1].rooms).toHaveLength(2);
    expect(JSON.parse(logger.warn.mock.calls[0][0])).toMatchObject({
      event: "SITEMINDER_HOTEL_ROOMS_UNAVAILABLE",
      hotelCode: "PMSXTEST1",
      traceToken: "trace-1",
    });
  });

  test("keeps showing the linked rooms of a hotel SiteMinder does not answer for, without calling them gone", async () => {
    const { overview, tables } = build({
      getRoomRates: async () => {
        throw new SiteMinderApiError(503, "SiteMinder is down");
      },
    });
    await linkRoom(tables, { externalRoomTypeName: "Dormitory Room" });
    await linkRoom(tables, { externalRoomTypeId: "FAM", domitsPropertyId: "villa-2", status: "INACTIVE" });

    expect(await overview.list({ userId: "host-1" })).toEqual({
      hotels: [
        {
          hotelCode: "PMSXTEST1",
          rooms: [{ roomTypeCode: "DORM", roomTypeName: "Dormitory Room", domitsPropertyIds: ["villa-1"], inSiteMinder: true }],
          roomsError: "SITEMINDER_UNAVAILABLE",
        },
      ],
    });
  });

  test("gives a hotel without room rates an empty list and no error, so the screen can tell it apart", async () => {
    const { overview } = build({ getRoomRates: async () => [] });

    expect(await overview.list({ userId: "host-1" })).toEqual({ hotels: [{ hotelCode: "PMSXTEST1", rooms: [], roomsError: null }] });
  });

  test("lets a database error surface instead of calling it a SiteMinder problem", async () => {
    const { overview, tables } = build();
    tables.roomTypes.listByAccountId = async () => {
      throw new Error("database down");
    };

    await expect(overview.list({ userId: "host-1" })).rejects.toThrow("database down");
  });

  test("refuses to list without a user", async () => {
    const { overview } = build();

    await expect(overview.list({ userId: " " })).rejects.toMatchObject({ code: "SITEMINDER_MAPPING_INVALID" });
  });
});
