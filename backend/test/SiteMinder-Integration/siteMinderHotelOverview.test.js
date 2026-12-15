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
            { roomTypeCode: "DORM", roomTypeName: "Dormitory Room", domitsPropertyId: "villa-1" },
            { roomTypeCode: "FAM", roomTypeName: "Family Room", domitsPropertyId: null },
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

    expect(hotels[0].rooms.map((room) => room.domitsPropertyId)).toEqual([null, null]);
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
