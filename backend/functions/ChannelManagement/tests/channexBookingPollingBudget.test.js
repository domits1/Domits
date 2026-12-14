import ChannexBookingPollingService from "../../.shared/channelManagement/services/channexBookingPollingService.js";
import { orderMappingsForPoll } from "../../.shared/channelManagement/utils/channexBookingPollUtils.js";

const START_MS = 1_765_447_860_000; // 11 Dec 2026, 10:11 UTC
const SECOND = 1_000;

const account = (id) => ({ id, userId: `user-${id}`, status: "CONNECTED", credentialsRef: `secret-${id}` });
const mapping = (domitsPropertyId) => ({
  domitsPropertyId,
  externalPropertyId: `channex-${domitsPropertyId}`,
  status: "ACTIVE",
});

// Every listing poll takes `secondsPerListing` of fake time, like a slow Channex.
const buildService = ({ accounts, mappingsByAccount, states = [], secondsPerListing = 20, pullResponse }) => {
  const sync = {
    tryAcquireLock: jest.fn(async () => ({ acquired: true })),
    releaseLock: jest.fn(async () => {}),
    insertLog: jest.fn(async (row) => row),
    listStatesBySyncTypePrefix: jest.fn(async () => states),
  };
  const pull = jest.fn(async () => {
    Date.now.mockReturnValue(Date.now() + secondsPerListing * SECOND);
    return pullResponse ?? { statusCode: 200, response: { overallSuccess: true } };
  });
  const service = new ChannexBookingPollingService({
    accounts: { listByChannel: jest.fn(async () => accounts) },
    props: { listByAccountId: jest.fn(async (accountId) => mappingsByAccount[accountId] ?? []) },
    sync,
    channexCredentialStore: { readSecretOrNull: jest.fn(async () => ({ apiKey: "test-key" })) },
    pullLatestChannexBookingsForResolvedContext: pull,
  });
  return { service, sync, pull };
};

const polledListings = (pull) => pull.mock.calls.map(([args]) => args.normalizedDomitsPropertyId);

describe("Channex booking poll budget", () => {
  const realEnabled = process.env.CHANNEX_BOOKING_POLL_ENABLED;

  beforeEach(() => {
    process.env.CHANNEX_BOOKING_POLL_ENABLED = "true";
    jest.spyOn(Date, "now").mockReturnValue(START_MS);
  });

  afterEach(() => {
    process.env.CHANNEX_BOOKING_POLL_ENABLED = realEnabled;
    jest.restoreAllMocks();
  });

  // 11 Dec 2026: a slow Channex let the poll run past 60 seconds and AWS cut it off.
  test("starts no listing after 45 seconds and counts the rest as deferred", async () => {
    const { service, pull } = buildService({
      accounts: [account("a")],
      mappingsByAccount: { a: ["p1", "p2", "p3", "p4"].map(mapping) },
    });

    const { response } = await service.pollLatestChannexBookings({ enabled: true });

    expect(polledListings(pull)).toEqual(["p1", "p2", "p3"]);
    expect(response.stoppedEarly).toBe(true);
    expect(response.propertiesDeferredCount).toBe(1);
  });

  test("a second account starts nothing once the budget is spent", async () => {
    const { service, pull } = buildService({
      accounts: [account("a"), account("b")],
      mappingsByAccount: { a: ["p1", "p2", "p3"].map(mapping), b: ["p4", "p5"].map(mapping) },
    });

    const { response } = await service.pollLatestChannexBookings({ enabled: true });

    expect(polledListings(pull)).toEqual(["p1", "p2", "p3"]);
    expect(response.propertiesDeferredCount).toBe(2);
  });

  test("polls every listing and reports no deferral when there is time", async () => {
    const { service, pull } = buildService({
      accounts: [account("a")],
      mappingsByAccount: { a: ["p1", "p2"].map(mapping) },
      secondsPerListing: 5,
    });

    const { response } = await service.pollLatestChannexBookings({ enabled: true });

    expect(polledListings(pull)).toEqual(["p1", "p2"]);
    expect(response.stoppedEarly).toBe(false);
    expect(response.propertiesDeferredCount).toBe(0);
  });

  // Without an order, a long slow period would skip the same listings at the end of the list every run.
  test("polls never-polled listings first, then the one polled longest ago", async () => {
    const { service, pull, sync } = buildService({
      accounts: [account("a")],
      mappingsByAccount: { a: ["p1", "p2", "p3"].map(mapping) },
      states: [
        { syncType: "booking_poll:p1", lastSyncedAt: START_MS - 5 * 60 * SECOND },
        { syncType: "booking_poll:p3", lastSyncedAt: START_MS - 20 * 60 * SECOND },
      ],
      secondsPerListing: 1,
    });

    await service.pollLatestChannexBookings({ enabled: true });

    expect(sync.listStatesBySyncTypePrefix).toHaveBeenCalledWith("a", "booking_poll:");
    expect(polledListings(pull)).toEqual(["p2", "p3", "p1"]);
  });

  // The poll is the backup for missed bookings; a failing read for the order must not stop it.
  test("polls in the original order when the last poll times cannot be read", async () => {
    const { service, pull, sync } = buildService({
      accounts: [account("a")],
      mappingsByAccount: { a: ["p1", "p2"].map(mapping) },
      secondsPerListing: 1,
    });
    sync.listStatesBySyncTypePrefix.mockRejectedValue(new Error("database unavailable"));
    jest.spyOn(console, "warn").mockImplementation(() => {});

    const { statusCode } = await service.pollLatestChannexBookings({ enabled: true });

    expect(statusCode).toBe(200);
    expect(polledListings(pull)).toEqual(["p1", "p2"]);
  });

  test("a feed that timed out releases the listing's lock as failed", async () => {
    const { service, sync } = buildService({
      accounts: [account("a")],
      mappingsByAccount: { a: [mapping("p1")] },
      secondsPerListing: 8,
      pullResponse: {
        statusCode: 502,
        response: { overallSuccess: false, errors: [{ code: "CHANNEX_BOOKING_FEED_TIMEOUT" }] },
      },
    });

    await service.pollLatestChannexBookings({ enabled: true });

    expect(sync.releaseLock).toHaveBeenCalledWith("a", "booking_poll:p1", expect.objectContaining({ status: "FAILED" }));
  });
});

describe("orderMappingsForPoll", () => {
  test("keeps the original order among never-polled listings and does not change the input", () => {
    const mappings = ["p1", "p2", "p3"].map(mapping);
    const lastPolledAt = new Map([["p2", 100]]);

    const ordered = orderMappingsForPoll(mappings, lastPolledAt);

    expect(ordered.map((item) => item.domitsPropertyId)).toEqual(["p1", "p3", "p2"]);
    expect(mappings.map((item) => item.domitsPropertyId)).toEqual(["p1", "p2", "p3"]);
  });
});
