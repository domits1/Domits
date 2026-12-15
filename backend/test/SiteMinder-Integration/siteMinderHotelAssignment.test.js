import { describe, expect, jest, test } from "@jest/globals";
import { SiteMinderHotelAssignment } from "../../functions/SiteMinder-Integration/business/siteMinderHotelAssignment.js";
import { fakeTables, PMSXTEST1_ROOM_RATES } from "./siteMinderFakeTables.js";

const build = ({ roomRates = PMSXTEST1_ROOM_RATES, hosts = ["host-1", "host-2"], tables = fakeTables() } = {}) => {
  const restClient = { getRoomRates: jest.fn(async () => roomRates) };
  const hostLookup = { hasProperties: jest.fn(async (userId) => hosts.includes(userId)) };
  let n = 0;
  const assignment = new SiteMinderHotelAssignment({
    accounts: tables.accounts,
    props: tables.props,
    restClient,
    hostLookup,
    credentialsRef: "domits/siteminder/pmsxchange",
    now: () => 1000,
    newId: () => `account-${(n += 1)}`,
    logger: { warn: jest.fn() },
  });
  return { assignment, tables, restClient, hostLookup };
};

const assign = (assignment, overrides = {}) => assignment.assign({ userId: "host-1", hotelCode: "PMSXTEST1", ...overrides });

describe("SiteMinderHotelAssignment.assign", () => {
  test("gives the host a connected SiteMinder account for the hotel code", async () => {
    const { assignment, tables, restClient } = build();

    const result = await assign(assignment);

    expect(restClient.getRoomRates).toHaveBeenCalledWith("PMSXTEST1");
    expect(tables.rows.accounts).toEqual([
      expect.objectContaining({
        id: "account-1",
        userId: "host-1",
        channel: "SITEMINDER",
        externalAccountId: "PMSXTEST1",
        displayName: "SiteMinder PMSXTEST1",
        status: "CONNECTED",
        credentialsRef: "domits/siteminder/pmsxchange",
        createdAt: 1000,
        updatedAt: 1000,
      }),
    ]);
    expect(result).toEqual({ outcome: "ASSIGNED", hotelCode: "PMSXTEST1", userId: "host-1", integrationAccountId: "account-1", roomTypes: 2 });
  });

  test("changes nothing when the hotel is already assigned to the same host", async () => {
    const tables = fakeTables();
    const { assignment } = build({ tables });
    await assign(assignment);

    const result = await assign(assignment);

    expect(tables.rows.accounts).toHaveLength(1);
    expect(result).toMatchObject({ outcome: "ALREADY_ASSIGNED", integrationAccountId: "account-1" });
  });

  test("gives each hotel of one host its own account", async () => {
    const tables = fakeTables();
    const { assignment } = build({ tables });

    await assign(assignment);
    await assign(assignment, { hotelCode: "PMSXTEST2" });

    expect(tables.rows.accounts.map((row) => [row.userId, row.externalAccountId])).toEqual([
      ["host-1", "PMSXTEST1"],
      ["host-1", "PMSXTEST2"],
    ]);
  });

  test("moves a hotel without linked villas to another host, so a wrong host can be corrected", async () => {
    const tables = fakeTables();
    const { assignment } = build({ tables });
    await assign(assignment);

    const result = await assign(assignment, { userId: "host-2" });

    expect(tables.rows.accounts).toEqual([expect.objectContaining({ id: "account-1", userId: "host-2", externalAccountId: "PMSXTEST1" })]);
    expect(result).toMatchObject({ outcome: "MOVED", userId: "host-2", previousUserId: "host-1", integrationAccountId: "account-1" });
  });

  test("refuses a hotel of another host once a villa is linked to it, and changes nothing", async () => {
    const tables = fakeTables();
    const { assignment } = build({ tables });
    await assign(assignment);
    await tables.props.upsert({ integrationAccountId: "account-1", domitsPropertyId: "villa-1", externalPropertyId: "PMSXTEST1", status: "ACTIVE" });

    await expect(assign(assignment, { userId: "host-2" })).rejects.toMatchObject({ code: "SITEMINDER_HOTEL_ASSIGNED_TO_OTHER_HOST" });
    expect(tables.rows.accounts).toEqual([expect.objectContaining({ userId: "host-1" })]);
  });

  test("still moves the hotel when its only villa link was switched off", async () => {
    const tables = fakeTables();
    const { assignment } = build({ tables });
    await assign(assignment);
    await tables.props.upsert({ integrationAccountId: "account-1", domitsPropertyId: "villa-1", externalPropertyId: "PMSXTEST1", status: "INACTIVE" });

    await expect(assign(assignment, { userId: "host-2" })).resolves.toMatchObject({ outcome: "MOVED" });
  });

  test("refuses a user with no Domits property, without calling SiteMinder", async () => {
    const { assignment, tables, restClient } = build({ hosts: [] });

    await expect(assign(assignment)).rejects.toMatchObject({ code: "SITEMINDER_HOST_NOT_FOUND" });
    expect(restClient.getRoomRates).not.toHaveBeenCalled();
    expect(tables.rows.accounts).toEqual([]);
  });

  test("refuses a hotel that SiteMinder returns no room rates for, and stores nothing", async () => {
    const { assignment, tables } = build({ roomRates: [] });

    await expect(assign(assignment)).rejects.toMatchObject({ code: "SITEMINDER_HOTEL_HAS_NO_ROOM_RATES" });
    expect(tables.rows.accounts).toEqual([]);
  });

  test("stores nothing when SiteMinder cannot be reached", async () => {
    const { assignment, tables, restClient } = build();
    restClient.getRoomRates.mockRejectedValueOnce(new Error("timeout"));

    await expect(assign(assignment)).rejects.toThrow("timeout");
    expect(tables.rows.accounts).toEqual([]);
  });

  test.each([
    ["userId", { userId: " " }],
    ["hotelCode", { hotelCode: undefined }],
  ])("refuses an empty %s", async (label, overrides) => {
    const { assignment } = build();

    await expect(assign(assignment, overrides)).rejects.toThrow(`${label} is required`);
  });
});
