import ChannexChannelDisconnectService from "../../.shared/channelManagement/services/channexChannelDisconnectService.js";

// Design note D5 (#506): switching an OTA off only checks and marks the channel DISCONNECTING. The
// outbox worker then closes the dates, waits and deactivates, so the host never waits on Channex.
const listing = { propertyId: "listing-1", hostId: "host-1", title: "Villa Malee" };
const account = { id: "account-1", credentialsRef: "domits-channex-secret" };
const live = { id: "mapping-1", status: "ACTIVE", externalPropertyId: "channex-property-1" };
const bookingCom = { channexChannelId: "c1", otaCode: "BookingCom", isActive: true };

const build = ({
  found = listing,
  hostAccount = account,
  mapping = live,
  secret = { apiKey: "key-1" },
  listed = { success: true, channels: [bookingCom] },
  existingRow = null,
} = {}) => {
  const channex = { listChannels: jest.fn().mockResolvedValue(listed) };
  const channels = {
    findByChannelAndListing: jest.fn().mockResolvedValue(existingRow),
    startDisconnect: jest.fn().mockResolvedValue(undefined),
    acknowledgeDisconnected: jest.fn().mockResolvedValue(true),
  };
  const service = new ChannexChannelDisconnectService({
    listings: { findListing: jest.fn().mockResolvedValue(found) },
    accounts: { findByUserIdAndChannel: jest.fn().mockResolvedValue(hostAccount) },
    props: { findInUseByAccountAndListing: jest.fn().mockResolvedValue(mapping) },
    credentialStore: { readSecretOrNull: jest.fn().mockResolvedValue(secret) },
    channex,
    channels,
    now: () => 1000,
  });
  return { service, channex, channels };
};

const disconnect = (service, channexChannelId = "c1") =>
  service.requestDisconnect({ userId: "host-1", domitsPropertyId: "listing-1", channexChannelId });

describe("ChannexChannelDisconnectService.requestDisconnect", () => {
  test("marks a live channel of the host's listing DISCONNECTING and answers at once", async () => {
    const { service, channex, channels } = build();

    const result = await disconnect(service);

    expect(channex.listChannels).toHaveBeenCalledWith({ apiKey: "key-1" }, "channex-property-1");
    // An Airbnb channel carries several listings: only this listing's row on it counts (#4130).
    expect(channels.findByChannelAndListing).toHaveBeenCalledWith("c1", "listing-1");
    expect(channels.startDisconnect).toHaveBeenCalledWith({
      channexChannelId: "c1",
      otaCode: "BookingCom",
      integrationPropertyId: "mapping-1",
      domitsPropertyId: "listing-1",
      hostId: "host-1",
      now: 1000,
    });
    expect(result).toEqual({
      statusCode: 202,
      response: { channel: { channexChannelId: "c1", otaCode: "BookingCom", label: "DISCONNECTING" } },
    });
  });

  // A double click or a retry after a lost answer must not restart the wait the worker counts from.
  test("a channel that is already disconnecting is answered the same way without a new write", async () => {
    const { service, channels } = build({ existingRow: { channexChannelId: "c1", status: "DISCONNECTING" } });

    const result = await disconnect(service);

    expect(result.statusCode).toBe(202);
    expect(result.response.channel.label).toBe("DISCONNECTING");
    expect(channels.startDisconnect).not.toHaveBeenCalled();
  });

  // After an earlier disconnect that ended, or one that went to ERROR, the host can switch it off again.
  test.each(["DISCONNECTED", "ERROR"])("a %s row of a channel that is active again starts a new disconnect", async (status) => {
    const { service, channels } = build({ existingRow: { channexChannelId: "c1", status } });

    expect((await disconnect(service)).statusCode).toBe(202);
    expect(channels.startDisconnect).toHaveBeenCalled();
  });

  // Two first clicks at once: both find no row, the unique index refuses the second insert. That request
  // still started nothing new, so the host gets the same answer as the first (review finding 1, A).
  test("a save that loses to a simultaneous request for the same channel is answered DISCONNECTING", async () => {
    const { service, channels } = build();
    channels.findByChannelAndListing
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ channexChannelId: "c1", status: "DISCONNECTING" });
    channels.startDisconnect.mockRejectedValue(new Error("duplicate key value violates unique constraint"));

    const result = await disconnect(service);

    expect(result.statusCode).toBe(202);
    expect(result.response.channel.label).toBe("DISCONNECTING");
  });

  test("a save that fails for another reason is not hidden", async () => {
    const { service, channels } = build();
    channels.startDisconnect.mockRejectedValue(new Error("database unreachable"));

    await expect(disconnect(service)).rejects.toThrow("database unreachable");
  });

  // Nothing to close: Channex already stopped exchanging with this OTA.
  test("a channel Channex already reports inactive is answered DISCONNECTED without a write", async () => {
    const { service, channels } = build({ listed: { success: true, channels: [{ ...bookingCom, isActive: false }] } });

    const result = await disconnect(service);

    expect(result).toEqual({
      statusCode: 200,
      response: { channel: { channexChannelId: "c1", otaCode: "BookingCom", label: "DISCONNECTED" } },
    });
    expect(channels.startDisconnect).not.toHaveBeenCalled();
  });

  // The channel id comes from the browser; only a channel of this listing's Channex property is accepted.
  test("a channel that is not on the listing's Channex property is refused", async () => {
    const { service, channels } = build();

    const result = await disconnect(service, "someone-elses-channel");

    expect(result.statusCode).toBe(404);
    expect(result.response.errorCode).toBe("DISTRIBUTION_CHANNEL_NOT_FOUND");
    expect(channels.startDisconnect).not.toHaveBeenCalled();
  });

  test.each([
    ["no account row", { hostAccount: null }],
    ["no mapping", { mapping: null }],
    ["a claim still being set up", { mapping: { ...live, status: "PROVISIONING", externalPropertyId: null } }],
  ])("with %s it answers 409 DISTRIBUTION_NOT_TURNED_ON and Channex is not asked", async (_label, options) => {
    const { service, channex } = build(options);

    const result = await disconnect(service);

    expect(result.statusCode).toBe(409);
    expect(result.response.errorCode).toBe("DISTRIBUTION_NOT_TURNED_ON");
    expect(channex.listChannels).not.toHaveBeenCalled();
  });

  test("without a readable Channex key it answers 503 DISTRIBUTION_NOT_CONFIGURED", async () => {
    const { service, channels } = build({ secret: null });

    const result = await disconnect(service);

    expect(result.statusCode).toBe(503);
    expect(result.response.errorCode).toBe("DISTRIBUTION_NOT_CONFIGURED");
    expect(channels.startDisconnect).not.toHaveBeenCalled();
  });

  // Without Channex's answer Domits cannot know the channel belongs to this listing, so nothing is marked.
  test("when Channex cannot be read it answers 503 DISTRIBUTION_TRY_AGAIN and logs why", async () => {
    const { service, channels } = build({ listed: { success: false, channels: [], errorCode: "CHANNEX_CHANNELS_TIMEOUT" } });
    const log = jest.spyOn(console, "error").mockImplementation(() => {});

    const result = await disconnect(service);

    expect(result.statusCode).toBe(503);
    expect(result.response.errorCode).toBe("DISTRIBUTION_TRY_AGAIN");
    expect(JSON.parse(log.mock.calls[0][0])).toEqual({
      event: "CHANNEX_DISCONNECT_CHANNELS_UNAVAILABLE",
      domitsPropertyId: "listing-1",
      error: "CHANNEX_CHANNELS_TIMEOUT",
    });
    expect(channels.startDisconnect).not.toHaveBeenCalled();
    log.mockRestore();
  });

  // The key cannot be read at all (Secrets Manager unreachable): a moment later it may work again.
  test("when the Channex key cannot be read it answers 503 DISTRIBUTION_TRY_AGAIN and logs why", async () => {
    const { service, channex, channels } = build();
    service.credentialStore.readSecretOrNull.mockRejectedValue(new Error("Secrets Manager unreachable"));
    const log = jest.spyOn(console, "error").mockImplementation(() => {});

    const result = await disconnect(service);

    expect(result.statusCode).toBe(503);
    expect(result.response.errorCode).toBe("DISTRIBUTION_TRY_AGAIN");
    expect(JSON.parse(log.mock.calls[0][0])).toEqual({
      event: "CHANNEX_DISCONNECT_CHANNELS_UNAVAILABLE",
      domitsPropertyId: "listing-1",
      error: "Secrets Manager unreachable",
    });
    expect(channex.listChannels).not.toHaveBeenCalled();
    expect(channels.startDisconnect).not.toHaveBeenCalled();
    log.mockRestore();
  });

  test.each([
    ["a listing that does not exist", { found: null }, 404],
    ["someone else's listing", { found: { ...listing, hostId: "host-2" } }, 403],
  ])("refuses %s before anything else", async (_label, options, statusCode) => {
    const { service, channex, channels } = build(options);

    expect((await disconnect(service)).statusCode).toBe(statusCode);
    expect(channex.listChannels).not.toHaveBeenCalled();
    expect(channels.startDisconnect).not.toHaveBeenCalled();
  });
});

// Outside-disconnect (D7): a channel switched off or deleted in Channex itself shows "Needs attention" from its
// ACTIVE row. When the host then switches it off in Domits, there is nothing left to switch off in Channex: the
// row is closed, so the card stops asking for attention (review of #4154, 7 Dec).
describe("ChannexChannelDisconnectService.requestDisconnect, channels already off outside Domits", () => {
  test("an inactive channel with a connected row closes the row and answers DISCONNECTED", async () => {
    const { service, channels } = build({
      listed: { success: true, channels: [{ ...bookingCom, isActive: false }] },
      existingRow: { id: "row-1", channexChannelId: "c1", status: "ACTIVE" },
    });

    const result = await disconnect(service);

    expect(channels.acknowledgeDisconnected).toHaveBeenCalledWith("row-1", 1000);
    expect(channels.startDisconnect).not.toHaveBeenCalled();
    expect(result).toEqual({
      statusCode: 200,
      response: { channel: { channexChannelId: "c1", otaCode: "BookingCom", label: "DISCONNECTED" } },
    });
  });

  test("an inactive channel after a failed switch-off closes the row too", async () => {
    const { service, channels } = build({
      listed: { success: true, channels: [{ ...bookingCom, isActive: false }] },
      existingRow: { id: "row-1", channexChannelId: "c1", status: "ERROR" },
    });

    await disconnect(service);

    expect(channels.acknowledgeDisconnected).toHaveBeenCalledWith("row-1", 1000);
  });

  // The card of a channel deleted in Channex comes from the row, so the 404 would leave it stuck.
  test("a channel gone from Channex but with this listing's row is closed and answered DISCONNECTED", async () => {
    const { service, channels } = build({
      listed: { success: true, channels: [] },
      existingRow: { id: "row-2", channexChannelId: "c7", otaCode: "Airbnb", status: "ACTIVE" },
    });

    const result = await disconnect(service, "c7");

    expect(channels.findByChannelAndListing).toHaveBeenCalledWith("c7", "listing-1");
    expect(channels.acknowledgeDisconnected).toHaveBeenCalledWith("row-2", 1000);
    expect(result).toEqual({
      statusCode: 200,
      response: { channel: { channexChannelId: "c7", otaCode: "Airbnb", label: "DISCONNECTED" } },
    });
  });

  // The worker is already taking it off; it finishes on Channex's 404 by itself.
  test("a channel gone from Channex while its switch-off runs stays DISCONNECTING without a write", async () => {
    const { service, channels } = build({
      listed: { success: true, channels: [] },
      existingRow: { id: "row-3", channexChannelId: "c7", otaCode: "Vrbo", status: "DISCONNECTING" },
    });

    const result = await disconnect(service, "c7");

    expect(result.statusCode).toBe(202);
    expect(result.response.channel.label).toBe("DISCONNECTING");
    expect(channels.acknowledgeDisconnected).not.toHaveBeenCalled();
  });

  test("an inactive channel without a row is answered DISCONNECTED without a write", async () => {
    const { service, channels } = build({ listed: { success: true, channels: [{ ...bookingCom, isActive: false }] } });

    await disconnect(service);

    expect(channels.acknowledgeDisconnected).not.toHaveBeenCalled();
  });
});
