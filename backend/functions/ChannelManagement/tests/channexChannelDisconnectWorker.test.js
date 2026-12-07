import ChannexChannelDisconnectWorker from "../../.shared/channelManagement/services/channexChannelDisconnectWorker.js";

// Design note D5 (#506): the outbox worker switches one OTA off for one listing.
//
//   row DISCONNECTING, disconnectRequestedAt empty ─▶ close: availability 0 for the listing's room types
//   ≥ 60 s after the close ─▶ take off: remove this listing's mappings, then its property from the channel
//                            (or deactivate the channel when no other property is left)
//   ─▶ full sync queued (the other OTAs reopen), row DISCONNECTED
//   a failure ─▶ retry next run; not retryable or 8 attempts ─▶ full sync, row ERROR, logged
const NOW = 1_000_000;
const SECRET = { apiKey: "key-1" };
const ROW = {
  id: "row-1",
  integrationPropertyId: "mapping-1",
  domitsPropertyId: "listing-1",
  channexChannelId: "channel-1",
  otaCode: "Airbnb",
  status: "DISCONNECTING",
  disconnectRequestedAt: null,
  attemptCount: 0,
};
const CLOSED_ROW = { ...ROW, disconnectRequestedAt: NOW - 60_000 };

const channelWith = (overrides = {}) => ({
  channexChannelId: "channel-1",
  channelCode: "ABB",
  isActive: true,
  propertyIds: ["ext-property-1", "ext-property-2"],
  ratePlanMappings: [
    { id: "m-1", ratePlanId: "ext-rate-1", settings: { listing_id: "111" } },
    { id: "m-2", ratePlanId: "ext-rate-other", settings: { listing_id: "222" } },
  ],
  ...overrides,
});

const setup = ({ rows = [ROW], channel = channelWith(), locked = false } = {}) => {
  const channels = {
    listDisconnecting: jest.fn().mockResolvedValue(rows),
    markClosed: jest.fn().mockResolvedValue(true),
    recordRetry: jest.fn().mockResolvedValue(true),
    markDisconnected: jest.fn().mockResolvedValue(true),
    markError: jest.fn().mockResolvedValue(true),
  };
  const props = {
    listActiveByDomitsPropertyId: jest.fn().mockResolvedValue([
      { id: "mapping-1", integrationAccountId: "account-1", externalPropertyId: "ext-property-1" },
    ]),
  };
  const accounts = { getById: jest.fn().mockResolvedValue({ id: "account-1", credentialsRef: "secret-ref" }) };
  const roomTypes = {
    listByAccountId: jest.fn().mockResolvedValue([
      { externalPropertyId: "ext-property-1", externalRoomTypeId: "ext-room-1" },
      { externalPropertyId: "ext-property-2", externalRoomTypeId: "ext-room-other" },
    ]),
  };
  const ratePlans = {
    listByAccountId: jest.fn().mockResolvedValue([
      { externalRoomTypeId: "ext-room-1", externalRatePlanId: "ext-rate-1" },
      { externalRoomTypeId: "ext-room-other", externalRatePlanId: "ext-rate-other" },
    ]),
  };
  const credentialStore = { readSecretOrNull: jest.fn().mockResolvedValue(SECRET) };
  const channex = {
    pushAvailability: jest.fn().mockResolvedValue({ success: true, results: [{ success: true, warnings: [] }] }),
    getChannel: jest.fn().mockResolvedValue({ success: true, channel }),
    updateChannel: jest.fn().mockResolvedValue({ success: true }),
    deactivateChannel: jest.fn().mockResolvedValue({ success: true }),
  };
  const queueFullSync = jest.fn().mockResolvedValue(true);
  const locks = { tryLock: jest.fn().mockResolvedValue(!locked), unlock: jest.fn().mockResolvedValue(undefined) };
  const log = { error: jest.fn(), warn: jest.fn() };
  const worker = new ChannexChannelDisconnectWorker({
    channels,
    props,
    accounts,
    roomTypes,
    ratePlans,
    credentialStore,
    channex,
    queueFullSync,
    locks,
    now: () => NOW,
    log,
  });
  return { worker, channels, props, credentialStore, channex, queueFullSync, locks, log };
};

const runOnce = (worker) => worker.run({ deadline: NOW + 45_000 });

describe("ChannexChannelDisconnectWorker, close", () => {
  test("closes the listing's room types for the next 500 days and starts the wait", async () => {
    const { worker, channex, channels } = setup();

    await expect(runOnce(worker)).resolves.toEqual({ CLOSED: 1 });

    expect(channex.pushAvailability).toHaveBeenCalledWith(SECRET, [
      {
        externalPropertyId: "ext-property-1",
        externalRoomTypeId: "ext-room-1",
        values: [
          {
            property_id: "ext-property-1",
            room_type_id: "ext-room-1",
            date_from: "1970-01-01",
            date_to: "1971-05-15",
            availability: 0,
          },
        ],
      },
    ], expect.anything());
    expect(channels.markClosed).toHaveBeenCalledWith("row-1", NOW);
    expect(channex.getChannel).not.toHaveBeenCalled();
  });

  // pushAvailability has no timeout of its own: a hanging call would outlive the Lambda and keep the listing locked.
  test("the close gives up on Channex after the outbox's request timeout", async () => {
    const { worker, channex } = setup();

    await runOnce(worker);

    expect(channex.pushAvailability).toHaveBeenCalledWith(SECRET, expect.any(Array), { requestTimeoutMs: 8_000 });
  });

  // A 2xx with a warning means Channex ignored the change (#4083); the dates are not closed.
  test("a push Channex answered with a warning does not count as closed", async () => {
    const { worker, channex, channels } = setup();
    channex.pushAvailability.mockResolvedValue({
      success: true,
      results: [{ success: true, warnings: [{ property_id: "Not found" }] }],
    });

    await runOnce(worker);

    expect(channels.markClosed).not.toHaveBeenCalled();
    expect(channels.markError).toHaveBeenCalledWith("row-1", "CHANNEX_WARNING", NOW);
  });

  test("a failed push that can pass later is retried next run", async () => {
    const { worker, channex, channels } = setup();
    channex.pushAvailability.mockResolvedValue({
      success: false,
      results: [{ success: false, httpStatus: 503, errorCode: "CHANNEX_AVAILABILITY_PUSH_503", warnings: [] }],
    });

    await expect(runOnce(worker)).resolves.toEqual({ RETRY: 1 });
    expect(channels.recordRetry).toHaveBeenCalledWith("row-1", "CHANNEX_AVAILABILITY_PUSH_503", NOW);
  });
});

describe("ChannexChannelDisconnectWorker, take off", () => {
  // A channel deleted in Channex cannot carry the listing any more, so the switch-off has nothing left to do.
  test("a channel Channex no longer knows finishes the disconnect", async () => {
    const { worker, channex, channels, queueFullSync } = setup({ rows: [CLOSED_ROW] });
    channex.getChannel.mockResolvedValue({ success: false, retryable: false, errorCode: "CHANNEX_CHANNEL_404" });

    await expect(runOnce(worker)).resolves.toEqual({ DISCONNECTED: 1 });
    expect(channex.updateChannel).not.toHaveBeenCalled();
    expect(queueFullSync).toHaveBeenCalledWith("listing-1");
    expect(channels.markDisconnected).toHaveBeenCalledWith("row-1", NOW);
    expect(channels.markError).not.toHaveBeenCalled();
  });

  // Channex replaces a channel's mapping set as a whole, so two listings of one channel taken off at once would
  // overwrite each other's change. The channel gets its own lock next to the listing lock.
  test("a channel locked for another listing is left for the next run", async () => {
    const { worker, channex, locks } = setup({ rows: [CLOSED_ROW] });
    locks.tryLock.mockImplementation(async (_accountId, key) => key !== "channel:channel-1");

    await expect(runOnce(worker)).resolves.toEqual({ LOCKED: 1 });
    expect(channex.getChannel).not.toHaveBeenCalled();
    expect(locks.unlock).toHaveBeenCalledWith("account-1", "listing-1");
    expect(locks.unlock).not.toHaveBeenCalledWith("account-1", "channel:channel-1");
  });

  test("the take off holds the channel lock and releases it", async () => {
    const { worker, locks } = setup({ rows: [CLOSED_ROW] });

    await expect(runOnce(worker)).resolves.toEqual({ DISCONNECTED: 1 });
    expect(locks.tryLock).toHaveBeenCalledWith("account-1", "channel:channel-1");
    expect(locks.unlock).toHaveBeenCalledWith("account-1", "channel:channel-1");
  });

  test("waits a full minute after the close before touching the channel", async () => {
    const { worker, channex } = setup({ rows: [{ ...ROW, disconnectRequestedAt: NOW - 59_999 }] });

    await expect(runOnce(worker)).resolves.toEqual({ WAITING: 1 });
    expect(channex.getChannel).not.toHaveBeenCalled();
  });

  // A shared channel keeps the other listings: only this listing's mappings go, then its property.
  test("removes this listing's mappings, then its property, and keeps the other listing", async () => {
    const { worker, channex, channels, queueFullSync } = setup({ rows: [CLOSED_ROW] });

    await expect(runOnce(worker)).resolves.toEqual({ DISCONNECTED: 1 });

    expect(channex.updateChannel).toHaveBeenNthCalledWith(1, SECRET, "channel-1", {
      channelCode: "ABB",
      ratePlanMappings: [
        { id: "m-1", ratePlanId: "ext-rate-1", settings: null },
        { id: "m-2", ratePlanId: "ext-rate-other", settings: { listing_id: "222" } },
      ],
    });
    expect(channex.updateChannel).toHaveBeenNthCalledWith(2, SECRET, "channel-1", {
      channelCode: "ABB",
      propertyIds: ["ext-property-2"],
    });
    expect(channex.deactivateChannel).not.toHaveBeenCalled();
    expect(queueFullSync).toHaveBeenCalledWith("listing-1");
    expect(channels.markDisconnected).toHaveBeenCalledWith("row-1", NOW);
  });

  test("deactivates the channel when this listing was the only one on it", async () => {
    const { worker, channex, channels } = setup({
      rows: [CLOSED_ROW],
      channel: channelWith({
        propertyIds: ["ext-property-1"],
        ratePlanMappings: [{ id: "m-1", ratePlanId: "ext-rate-1", settings: {} }],
      }),
    });

    await runOnce(worker);

    expect(channex.updateChannel).toHaveBeenCalledTimes(1);
    expect(channex.deactivateChannel).toHaveBeenCalledWith(SECRET, "channel-1");
    expect(channels.markDisconnected).toHaveBeenCalled();
  });

  // A run that failed half way is repeated: what is already gone is not sent again.
  test("a listing already off the channel only finishes the disconnect", async () => {
    const { worker, channex, channels } = setup({
      rows: [CLOSED_ROW],
      channel: channelWith({
        propertyIds: ["ext-property-2"],
        ratePlanMappings: [{ id: "m-2", ratePlanId: "ext-rate-other", settings: {} }],
      }),
    });

    await runOnce(worker);

    expect(channex.updateChannel).not.toHaveBeenCalled();
    expect(channex.deactivateChannel).not.toHaveBeenCalled();
    expect(channels.markDisconnected).toHaveBeenCalled();
  });

  // When unsure, never switch off more than the host asked: deactivating a shared channel would take the
  // host's other listings off that OTA too (finding 1, 2 Dec).
  test.each([
    ["an empty property list", { propertyIds: [] }],
    ["a property list without this listing while its mappings are still there", { propertyIds: ["ext-property-2"] }],
  ])("%s stops before any change with ERROR", async (_label, overrides) => {
    const { worker, channex, channels } = setup({ rows: [CLOSED_ROW], channel: channelWith(overrides) });

    await expect(runOnce(worker)).resolves.toEqual({ ERROR: 1 });

    expect(channex.updateChannel).not.toHaveBeenCalled();
    expect(channex.deactivateChannel).not.toHaveBeenCalled();
    expect(channels.markError).toHaveBeenCalledWith("row-1", "CHANNEX_CHANNEL_PROPERTIES_UNKNOWN", NOW);
  });

  test("a refused change ends in ERROR, reopens the other OTAs and is logged", async () => {
    const { worker, channex, channels, queueFullSync, log } = setup({ rows: [CLOSED_ROW] });
    channex.updateChannel.mockResolvedValue({ success: false, retryable: false, errorCode: "validation_error" });

    await expect(runOnce(worker)).resolves.toEqual({ ERROR: 1 });

    expect(queueFullSync).toHaveBeenCalledWith("listing-1");
    expect(channels.markError).toHaveBeenCalledWith("row-1", "validation_error", NOW);
    expect(channels.markDisconnected).not.toHaveBeenCalled();
    expect(JSON.parse(log.error.mock.calls[0][0])).toMatchObject({
      event: "CHANNEX_CHANNEL_DISCONNECT_FAILED",
      domitsPropertyId: "listing-1",
      channexChannelId: "channel-1",
      errorCode: "validation_error",
    });
  });

  test("the eighth retryable failure gives up with ERROR", async () => {
    const { worker, channex, channels } = setup({ rows: [{ ...CLOSED_ROW, attemptCount: 7 }] });
    channex.getChannel.mockResolvedValue({ success: false, retryable: true, errorCode: "CHANNEX_CHANNEL_503" });

    await runOnce(worker);

    expect(channels.recordRetry).not.toHaveBeenCalled();
    expect(channels.markError).toHaveBeenCalledWith("row-1", "CHANNEX_CHANNEL_503", NOW);
  });
});

describe("ChannexChannelDisconnectWorker, around the steps", () => {
  test("a secret that cannot be read is retried, not given up", async () => {
    const { worker, credentialStore, channels } = setup();
    credentialStore.readSecretOrNull.mockRejectedValue(new Error("Secrets Manager down"));

    await expect(runOnce(worker)).resolves.toEqual({ RETRY: 1 });
    expect(channels.recordRetry).toHaveBeenCalledWith("row-1", "CHANNEX_SECRET_UNAVAILABLE", NOW);
  });

  test("a listing without its Channex mapping cannot be disconnected and ends in ERROR", async () => {
    const { worker, props, channels } = setup();
    props.listActiveByDomitsPropertyId.mockResolvedValue([]);

    await runOnce(worker);

    expect(channels.markError).toHaveBeenCalledWith("row-1", "NOT_MAPPED", NOW);
  });

  // The same listing lock as the outbox: two runs never work on one listing at once.
  test("a listing locked by another run is left for the next run", async () => {
    const { worker, channex, locks } = setup({ locked: true });

    await expect(runOnce(worker)).resolves.toEqual({ LOCKED: 1 });
    expect(channex.pushAvailability).not.toHaveBeenCalled();
    expect(locks.unlock).not.toHaveBeenCalled();
  });

  test("releases the lock also when a step throws, and goes on with the next row", async () => {
    const { worker, channex, locks, log } = setup({ rows: [ROW, { ...ROW, id: "row-2" }] });
    channex.pushAvailability.mockRejectedValueOnce(new Error("boom"));

    await expect(runOnce(worker)).resolves.toEqual({ THREW: 1, CLOSED: 1 });
    expect(locks.unlock).toHaveBeenCalledTimes(2);
    expect(log.error).toHaveBeenCalled();
  });

  // A repeating error must not hold the listing (closed on every OTA) forever: it counts as an attempt.
  test("an unexpected error counts as an attempt, and the eighth one ends in ERROR", async () => {
    const first = setup();
    first.channex.pushAvailability.mockRejectedValue(new Error("boom"));
    await runOnce(first.worker);
    expect(first.channels.recordRetry).toHaveBeenCalledWith("row-1", "UNEXPECTED_ERROR", NOW);

    const eighth = setup({ rows: [{ ...ROW, attemptCount: 7 }] });
    eighth.channex.pushAvailability.mockRejectedValue(new Error("boom"));
    await runOnce(eighth.worker);
    expect(eighth.queueFullSync).toHaveBeenCalledWith("listing-1");
    expect(eighth.channels.markError).toHaveBeenCalledWith("row-1", "UNEXPECTED_ERROR", NOW);
  });

  test("an error while recording the error is only logged", async () => {
    const { worker, channex, channels, log } = setup();
    channex.pushAvailability.mockRejectedValue(new Error("boom"));
    channels.recordRetry.mockRejectedValue(new Error("database down"));

    await expect(runOnce(worker)).resolves.toEqual({ THREW: 1 });
    expect(log.error).toHaveBeenCalledTimes(2);
  });

  test("stops at the deadline", async () => {
    const { worker, channex } = setup();

    await expect(worker.run({ deadline: NOW })).resolves.toEqual({});
    expect(channex.pushAvailability).not.toHaveBeenCalled();
  });
});
