import ChannexDistributionListingsService from "../../.shared/channelManagement/services/channexDistributionListingsService.js";

// The Sync status card (#4294, channex_sync_status_card_design.md): every READY listing carries its sync status
// next to the platform cards, in the same list and refresh answers.
const NOW = 1_750_000_000_000;
const DAY = 24 * 60 * 60 * 1000;
const listing = {
  propertyId: "listing-1",
  hostId: "host-1",
  status: "ACTIVE",
  title: "Villa Malee",
  location: { country: "Netherlands" },
  guests: 4,
  roomRate: 150,
};
const live = { id: "mapping-1", status: "ACTIVE", externalPropertyId: "channex-property-1" };
const bookingComRow = {
  id: "row-1",
  channexChannelId: "c1",
  otaCode: "BookingCom",
  status: "ACTIVE",
  createdAt: NOW - 30 * DAY,
  lastErrorCode: null,
};

const build = ({
  mapping = live,
  summary = { lastSentAt: NOW - 60_000, waitingCount: 0 },
  rows = [bookingComRow],
} = {}) =>
  new ChannexDistributionListingsService({
    listings: { findListing: jest.fn().mockResolvedValue(listing) },
    accounts: { findByUserIdAndChannel: jest.fn().mockResolvedValue({ id: "account-1", credentialsRef: "ref" }) },
    props: { findInUseByAccountAndListing: jest.fn().mockResolvedValue(mapping) },
    outbox: {
      syncSummary: jest.fn().mockResolvedValue(summary),
      listRecentOutcomes: jest.fn().mockResolvedValue([]),
      listFullSyncRows: jest.fn().mockResolvedValue([]),
    },
    channex: {
      listChannels: jest.fn().mockResolvedValue({
        success: true,
        channels: [{ channexChannelId: "c1", otaCode: "BookingCom", isActive: true }],
      }),
    },
    credentialStore: { readSecretOrNull: jest.fn().mockResolvedValue({ apiKey: "key-1" }) },
    channelRows: {
      listByDomitsPropertyId: jest.fn().mockResolvedValue(rows),
      rememberConnected: jest.fn().mockResolvedValue(undefined),
      markReconnected: jest.fn().mockResolvedValue(true),
    },
    bookings: {
      listBookingActivityBySource: jest
        .fn()
        .mockResolvedValue([{ bookingSource: "BookingCom", upcomingCount: 2, lastReceivedAt: NOW - DAY }]),
    },
    importBookings: jest.fn().mockResolvedValue({ done: true }),
    roomTypes: { listByAccountId: jest.fn().mockResolvedValue([]) },
    ratePlans: { listByAccountId: jest.fn().mockResolvedValue([]) },
    now: () => NOW,
  });

const refresh = async (service) =>
  (await service.refreshListing({ userId: "host-1", domitsPropertyId: "listing-1" })).response.listing;

describe("ChannexDistributionListingsService sync status", () => {
  test("a READY listing carries the sync status", async () => {
    const service = build();

    const answered = await refresh(service);

    expect(answered.syncStatus).toEqual({
      state: "IN_SYNC",
      lastSentAt: NOW - 60_000,
      waitingCount: 0,
      upcomingBookingCount: 2,
      platforms: [{ otaCode: "BookingCom", upcomingBookingCount: 2, lastReceivedAt: NOW - DAY }],
      problems: [],
      problemCount: 0,
      postConnect: [],
    });
    expect(answered.syncStatusUnavailable).toBeUndefined();
    expect(service.outbox.listRecentOutcomes).toHaveBeenCalledWith("listing-1", { since: NOW - 7 * DAY });
    expect(service.outbox.listFullSyncRows).toHaveBeenCalledWith("listing-1");
  });

  // The card is extra; it must never take the platform cards down with it.
  test("a failing sync read keeps the channels", async () => {
    const service = build();
    service.outbox.listRecentOutcomes.mockRejectedValue(new Error("database down"));
    const log = jest.spyOn(console, "error").mockImplementation(() => {});

    const answered = await refresh(service);

    expect(answered.channels.map((channel) => channel.otaCode)).toEqual(["BookingCom"]);
    expect(answered.syncStatusUnavailable).toBe(true);
    expect(answered.syncStatus).toBeUndefined();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toContain("CHANNEX_DISTRIBUTION_SYNC_STATUS_UNAVAILABLE");
    log.mockRestore();
  });

  // Without the booking numbers the card would say "0 upcoming bookings", which is not true.
  test("a failing booking read makes the sync status unavailable too", async () => {
    const service = build();
    service.bookings.listBookingActivityBySource.mockRejectedValue(new Error("database down"));
    const log = jest.spyOn(console, "error").mockImplementation(() => {});

    const answered = await refresh(service);

    expect(answered.syncStatusUnavailable).toBe(true);
    expect(answered.syncStatus).toBeUndefined();
    log.mockRestore();
  });

  test("not-READY listings get no sync status", async () => {
    const service = build({ mapping: { id: "mapping-1", status: "PROVISIONING", externalPropertyId: null } });

    const answered = await refresh(service);

    expect(answered).not.toHaveProperty("syncStatus");
    expect(answered).not.toHaveProperty("syncStatusUnavailable");
  });

  test("waiting rows still turn a live card into Syncing", async () => {
    const service = build({ summary: { lastSentAt: null, waitingCount: 2 } });

    const answered = await refresh(service);

    expect(answered.channels[0].label).toBe("SYNCING");
    expect(answered.syncStatus.state).toBe("SENDING");
  });

  // The host comes back from connecting a platform; that first answer is when the checks matter most.
  test("a platform connected in this load shows its first checks", async () => {
    const service = build({ rows: [] });
    const justConnected = { ...bookingComRow, createdAt: NOW };
    service.channelRows.listByDomitsPropertyId.mockResolvedValueOnce([]).mockResolvedValueOnce([justConnected]);

    const answered = await refresh(service);

    expect(answered.syncStatus.postConnect).toEqual([
      {
        otaCode: "BookingCom",
        connectedAt: NOW,
        pricesSent: "DONE",
        availabilitySent: "DONE",
        bookingsImported: "DONE",
      },
    ]);
  });
});
