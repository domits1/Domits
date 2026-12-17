import ChannexDistributionListingsService from "../../.shared/channelManagement/services/channexDistributionListingsService.js";

// Design note D7 and section 6 (#506): after the Channex screen closes, the tab reads the listing again.
// The answer is one listing in the shape Rakib's cards read; the channels come live from Channex.
const listing = {
  propertyId: "listing-1",
  hostId: "host-1",
  status: "ACTIVE",
  title: "Villa Malee",
  location: { country: "Netherlands" },
  guests: 4,
  roomRate: 150,
};
const account = { id: "account-1", credentialsRef: "domits-channex-secret" };
const live = { id: "mapping-1", status: "ACTIVE", externalPropertyId: "channex-property-1" };

const build = ({
  found = listing,
  hostAccount = account,
  mapping = live,
  channels = null,
  waiting = false,
  secret = { apiKey: "key-1" },
  rows = [],
  bookingCounts = [],
} = {}) => {
  const channex = {
    listChannels: jest.fn().mockResolvedValue(
      channels ?? {
        success: true,
        channels: [
          { channexChannelId: "c1", otaCode: "BookingCom", isActive: true },
          { channexChannelId: "c2", otaCode: "Airbnb", isActive: false },
        ],
      }
    ),
  };
  const service = new ChannexDistributionListingsService({
    listings: { findListing: jest.fn().mockResolvedValue(found) },
    accounts: { findByUserIdAndChannel: jest.fn().mockResolvedValue(hostAccount) },
    props: { findInUseByAccountAndListing: jest.fn().mockResolvedValue(mapping) },
    outbox: {
      syncSummary: jest.fn().mockResolvedValue({ lastSentAt: null, waitingCount: waiting ? 1 : 0 }),
      listRecentOutcomes: jest.fn().mockResolvedValue([]),
      listFullSyncRows: jest.fn().mockResolvedValue([]),
    },
    channex,
    credentialStore: { readSecretOrNull: jest.fn().mockResolvedValue(secret) },
    channelRows: {
      listByDomitsPropertyId: jest.fn().mockResolvedValue(rows),
      rememberConnected: jest.fn().mockResolvedValue(undefined),
      markReconnected: jest.fn().mockResolvedValue(true),
    },
    bookings: { listBookingActivityBySource: jest.fn().mockResolvedValue(bookingCounts) },
    importBookings: jest.fn().mockResolvedValue({ done: true }),
    roomTypes: {
      listByAccountId: jest.fn().mockResolvedValue([
        { externalPropertyId: "channex-property-1", externalRoomTypeId: "room-1" },
        { externalPropertyId: "other-property", externalRoomTypeId: "room-other" },
      ]),
    },
    ratePlans: {
      listByAccountId: jest.fn().mockResolvedValue([
        { externalRoomTypeId: "room-1", externalRatePlanId: "rate-1" },
        { externalRoomTypeId: "room-other", externalRatePlanId: "rate-other" },
      ]),
    },
    now: () => 1000,
  });
  return { service, channex };
};

const refresh = (service) => service.refreshListing({ userId: "host-1", domitsPropertyId: "listing-1" });

describe("ChannexDistributionListingsService.refreshListing", () => {
  test("a live listing comes back READY with a label per connected OTA", async () => {
    const { service, channex } = build();

    const result = await refresh(service);

    expect(channex.listChannels).toHaveBeenCalledWith({ apiKey: "key-1" }, "channex-property-1");
    expect(result).toEqual({
      statusCode: 200,
      response: {
        listing: expect.objectContaining({
          propertyId: "listing-1",
          title: "Villa Malee",
          readiness: { ready: true, missing: [] },
          distribution: { status: "READY" },
          channels: [
            {
              channexChannelId: "c1",
              otaCode: "BookingCom",
              label: "LIVE",
              attentionReason: null,
              upcomingBookingCount: 0,
            },
            {
              channexChannelId: "c2",
              otaCode: "Airbnb",
              label: "DISCONNECTED",
              attentionReason: null,
              upcomingBookingCount: 0,
            },
          ],
        }),
      },
    });
  });

  // D5: the switch-off dialog says "You have N upcoming bookings from [OTA]".
  test("every channel carries the listing's upcoming bookings from that OTA", async () => {
    const { service } = build({
      bookingCounts: [
        { bookingSource: "BookingCom", upcomingCount: 2, lastReceivedAt: 1000 },
        { bookingSource: "DIRECT", upcomingCount: 7, lastReceivedAt: 1000 },
      ],
    });

    const { listing: answered } = (await refresh(service)).response;

    expect(service.bookings.listBookingActivityBySource).toHaveBeenCalledWith("listing-1", expect.any(Number));
    expect(answered.channels.map((channel) => channel.upcomingBookingCount)).toEqual([2, 0]);
  });

  // The count only adds a line to a dialog; it must never hide the labels.
  test("a count that cannot be read is null and the labels still show", async () => {
    const { service } = build();
    service.bookings.listBookingActivityBySource.mockRejectedValue(new Error("database down"));
    const log = jest.spyOn(console, "error").mockImplementation(() => {});

    const { listing: answered } = (await refresh(service)).response;

    expect(answered.channels).toEqual([
      {
        channexChannelId: "c1",
        otaCode: "BookingCom",
        label: "LIVE",
        attentionReason: null,
        upcomingBookingCount: null,
      },
      {
        channexChannelId: "c2",
        otaCode: "Airbnb",
        label: "DISCONNECTED",
        attentionReason: null,
        upcomingBookingCount: null,
      },
    ]);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  test("an active OTA shows SYNCING while the listing still has outbox rows waiting", async () => {
    const { service } = build({ waiting: true });

    const { listing: answered } = (await refresh(service)).response;

    expect(answered.channels[0].label).toBe("SYNCING");
  });

  // D5 and D7: right after the host switches an OTA off, Channex still says active. Domits' own row
  // decides, so a refresh shows "Disconnecting…" and not "Live" for the channel just switched off.
  // A failed switch-off on a channel Channex already reports inactive leaves nothing to fix, so it shows DISCONNECTED.
  test("a channel being disconnected shows DISCONNECTING and a failed one that is off anyway DISCONNECTED", async () => {
    const { service } = build({
      rows: [
        { channexChannelId: "c1", status: "DISCONNECTING" },
        { channexChannelId: "c2", status: "ERROR" },
      ],
    });

    const { listing: answered } = (await refresh(service)).response;

    expect(service.channelRows.listByDomitsPropertyId).toHaveBeenCalledWith("listing-1");
    expect(answered.channels).toEqual([
      {
        channexChannelId: "c1",
        otaCode: "BookingCom",
        label: "DISCONNECTING",
        attentionReason: null,
        upcomingBookingCount: 0,
      },
      {
        channexChannelId: "c2",
        otaCode: "Airbnb",
        label: "DISCONNECTED",
        attentionReason: null,
        upcomingBookingCount: 0,
      },
    ]);
  });

  // Section 6: NEEDS_ATTENTION carries a reason, so the card can tell the host what happened.
  test("a failed switch-off on a channel that is still active needs attention with the reason DISCONNECT_FAILED", async () => {
    const { service } = build({ rows: [{ channexChannelId: "c1", status: "ERROR" }] });

    const { listing: answered } = (await refresh(service)).response;

    expect(answered.channels[0]).toEqual({
      channexChannelId: "c1",
      otaCode: "BookingCom",
      label: "NEEDS_ATTENTION",
      attentionReason: "DISCONNECT_FAILED",
      upcomingBookingCount: 0,
    });
  });

  // Without the rows Domits could show "Live" for a channel being switched off, so it shows unknown.
  test("when the channel rows cannot be read, the channels are unavailable instead of guessed", async () => {
    const { service } = build();
    service.channelRows.listByDomitsPropertyId.mockRejectedValue(new Error("database unreachable"));
    const log = jest.spyOn(console, "error").mockImplementation(() => {});

    const { listing: answered } = (await refresh(service)).response;

    expect(answered.channelsUnavailable).toBe(true);
    expect(answered.channels).toEqual([]);
    log.mockRestore();
  });

  test.each([
    ["no account row", { hostAccount: null }, "NOT_ENABLED"],
    ["no mapping", { mapping: null }, "NOT_ENABLED"],
    ["a claim still being set up", { mapping: { ...live, status: "PROVISIONING" } }, "PROVISIONING"],
  ])("with %s the listing is %s and Channex is not asked", async (_label, options, status) => {
    const { service, channex } = build(options);

    const { listing: answered } = (await refresh(service)).response;

    expect(answered.distribution).toEqual({ status });
    expect(answered.channels).toEqual([]);
    expect(channex.listChannels).not.toHaveBeenCalled();
  });

  // The tab still loads when Channex does not answer; the host sees "unknown", never a guessed "Live".
  test("when Channex does not answer, the channels are unavailable instead of guessed", async () => {
    const { service } = build({ channels: { success: false, channels: [], errorCode: "CHANNEX_CHANNELS_TIMEOUT" } });
    const log = jest.spyOn(console, "error").mockImplementation(() => {});

    const { listing: answered } = (await refresh(service)).response;

    expect(answered.distribution).toEqual({ status: "READY" });
    expect(answered.channels).toEqual([]);
    expect(answered.channelsUnavailable).toBe(true);
    log.mockRestore();
  });

  test("when the Channex key cannot be read, the channels are unavailable and the tab still loads", async () => {
    const { service } = build();
    service.credentialStore.readSecretOrNull.mockRejectedValue(new Error("Secrets Manager unreachable"));
    const log = jest.spyOn(console, "error").mockImplementation(() => {});

    const result = await refresh(service);

    expect(result.statusCode).toBe(200);
    expect(result.response.listing.channelsUnavailable).toBe(true);
    log.mockRestore();
  });

  // Without the reason in the log, finding why channels are unknown needs database queries (live check, 26 Nov).
  test.each([
    [
      "Channex refuses",
      { channels: { success: false, channels: [], errorCode: "CHANNEX_CHANNELS_403" } },
      "CHANNEX_CHANNELS_403",
    ],
    ["the key is missing", { secret: null }, "MISSING_API_KEY"],
  ])("when %s, the reason is logged", async (_label, options, reason) => {
    const { service } = build(options);
    const log = jest.spyOn(console, "error").mockImplementation(() => {});

    await refresh(service);

    expect(JSON.parse(log.mock.calls[0][0])).toEqual({
      event: "CHANNEX_DISTRIBUTION_CHANNELS_UNAVAILABLE",
      domitsPropertyId: "listing-1",
      error: reason,
    });
    log.mockRestore();
  });

  test.each([
    ["a listing that does not exist", { found: null }, 404],
    ["someone else's listing", { found: { ...listing, hostId: "host-2" } }, 403],
  ])("refuses %s", async (_label, options, statusCode) => {
    const { service, channex } = build(options);

    expect((await refresh(service)).statusCode).toBe(statusCode);
    expect(channex.listChannels).not.toHaveBeenCalled();
  });
});

// Outside-disconnect detection (D7): Domits remembers which channels were connected, so the card can say when a
// channel was switched off or removed in Channex itself instead of through Domits.
describe("ChannexDistributionListingsService.refreshListing, outside disconnects", () => {
  test("an active channel without a row is remembered once as connected; an inactive one is not", async () => {
    const { service } = build();

    await refresh(service);

    expect(service.channelRows.rememberConnected).toHaveBeenCalledTimes(1);
    expect(service.channelRows.rememberConnected).toHaveBeenCalledWith({
      channexChannelId: "c1",
      otaCode: "BookingCom",
      integrationPropertyId: "mapping-1",
      domitsPropertyId: "listing-1",
      hostId: "host-1",
      lastErrorCode: null,
      now: 1000,
    });
  });

  test("a channel that already has a row is not remembered again", async () => {
    const { service } = build({ rows: [{ id: "row-1", channexChannelId: "c1", status: "ACTIVE" }] });

    await refresh(service);

    expect(service.channelRows.rememberConnected).not.toHaveBeenCalled();
  });

  // The host connected the channel again in the Channex screen after switching it off.
  test("a switched-off channel that is active again is marked reconnected and shows LIVE", async () => {
    const { service } = build({ rows: [{ id: "row-1", channexChannelId: "c1", status: "DISCONNECTED" }] });

    const { listing: answered } = (await refresh(service)).response;

    expect(service.channelRows.markReconnected).toHaveBeenCalledWith("row-1", 1000, null);
    expect(answered.channels[0].label).toBe("LIVE");
  });

  test("a connected channel that Channex now reports inactive was switched off outside Domits", async () => {
    const { service } = build({ rows: [{ id: "row-2", channexChannelId: "c2", status: "ACTIVE" }] });

    const { listing: answered } = (await refresh(service)).response;

    expect(answered.channels[1]).toMatchObject({
      channexChannelId: "c2",
      label: "NEEDS_ATTENTION",
      attentionReason: "DISCONNECTED_OUTSIDE_DOMITS",
    });
  });

  // Taking a listing off a channel removes it from the listing's channels in Channex, so the card would vanish.
  test("a channel no longer on the listing keeps its card from Domits' row", async () => {
    const { service } = build({
      rows: [
        { id: "row-3", channexChannelId: "c3", otaCode: "Vrbo", status: "DISCONNECTED" },
        { id: "row-4", channexChannelId: "c4", otaCode: "Airbnb", status: "ACTIVE" },
      ],
    });

    const { listing: answered } = (await refresh(service)).response;

    expect(answered.channels.slice(2)).toEqual([
      {
        channexChannelId: "c3",
        otaCode: "Vrbo",
        label: "DISCONNECTED",
        attentionReason: null,
        upcomingBookingCount: 0,
      },
      {
        channexChannelId: "c4",
        otaCode: "Airbnb",
        label: "NEEDS_ATTENTION",
        attentionReason: "DISCONNECTED_OUTSIDE_DOMITS",
        upcomingBookingCount: 0,
      },
    ]);
  });

  // Remembering a channel only helps later; a failed write must not hide the channels the host asked for.
  test("a row that cannot be saved is logged and the channels still come back", async () => {
    const { service } = build();
    service.channelRows.rememberConnected.mockRejectedValue(new Error("database unreachable"));
    const log = jest.spyOn(console, "error").mockImplementation(() => {});

    const { listing: answered } = (await refresh(service)).response;

    expect(answered.channels.map((channel) => channel.label)).toEqual(["LIVE", "DISCONNECTED"]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("CHANNEX_DISTRIBUTION_CHANNEL_ROW_FAILED"));
    log.mockRestore();
  });
});

// #3582: a host's bookings made on the OTA before connecting are imported once, when Domits first sees the channel
// active (or active again). The channel is only remembered after the import, so a failed import is tried again.
describe("ChannexDistributionListingsService.refreshListing, existing bookings", () => {
  test("a channel seen active for the first time gets its existing bookings imported, then is remembered", async () => {
    const { service } = build();

    await refresh(service);

    expect(service.importBookings).toHaveBeenCalledTimes(1);
    expect(service.importBookings).toHaveBeenCalledWith({
      channex: service.channex,
      secret: { apiKey: "key-1" },
      channexChannelId: "c1",
      ratePlanIds: ["rate-1"],
    });
    expect(service.channelRows.rememberConnected).toHaveBeenCalled();
  });

  // Mounir's review: a refused import must not pass silently. The channel is still remembered (no retry on every
  // load), but its row carries the reason, and the refusal was logged for the alarm, so the team re-runs it by hand.
  test("a refused import remembers the channel flagged CHANNEX_IMPORT_REFUSED", async () => {
    const { service } = build();
    service.importBookings.mockResolvedValue({ done: true, refused: true });

    await refresh(service);

    expect(service.channelRows.rememberConnected).toHaveBeenCalledWith(
      expect.objectContaining({ channexChannelId: "c1", lastErrorCode: "CHANNEX_IMPORT_REFUSED" })
    );
  });

  test("a refused import on reconnect marks the row reconnected with the same flag", async () => {
    const { service } = build({ rows: [{ id: "row-1", channexChannelId: "c1", status: "DISCONNECTED" }] });
    service.importBookings.mockResolvedValue({ done: true, refused: true });

    await refresh(service);

    expect(service.channelRows.markReconnected).toHaveBeenCalledWith("row-1", 1000, "CHANNEX_IMPORT_REFUSED");
  });

  test("an import that must be tried again leaves the channel unremembered and the card unchanged", async () => {
    const { service } = build();
    service.importBookings.mockResolvedValue({ done: false });

    const { listing: answered } = (await refresh(service)).response;

    expect(service.channelRows.rememberConnected).not.toHaveBeenCalled();
    expect(answered.channels[0].label).toBe("LIVE");
  });

  test("an import that throws is logged and tried again next time", async () => {
    const { service } = build();
    service.importBookings.mockRejectedValue(new Error("boom"));
    const log = jest.spyOn(console, "error").mockImplementation(() => {});

    const { listing: answered } = (await refresh(service)).response;

    expect(service.channelRows.rememberConnected).not.toHaveBeenCalled();
    expect(answered.channels[0].label).toBe("LIVE");
    expect(log).toHaveBeenCalledWith(expect.stringContaining("CHANNEX_EXISTING_BOOKINGS_IMPORT_FAILED"));
    log.mockRestore();
  });

  // Bookings made on the OTA while the channel was switched off are imported when the host reconnects.
  test("a reconnected channel gets its bookings imported before it is marked reconnected", async () => {
    const { service } = build({ rows: [{ id: "row-1", channexChannelId: "c1", status: "DISCONNECTED" }] });

    await refresh(service);

    expect(service.importBookings).toHaveBeenCalledTimes(1);
    expect(service.channelRows.markReconnected).toHaveBeenCalledWith("row-1", 1000, null);
  });

  test("a channel that is already remembered is not imported again", async () => {
    const { service } = build({ rows: [{ id: "row-1", channexChannelId: "c1", status: "ACTIVE" }] });

    await refresh(service);

    expect(service.importBookings).not.toHaveBeenCalled();
  });
});
