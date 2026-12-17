const { ChannexProviderClient, CREDENTIALS, jsonResponse, useMockedFetch } = require("./channexProviderClientTestUtils.js");

// #3582: bookings made on an OTA before its channel was connected are not in the Channex booking feed. Channex
// pulls them in with the channel action load_future_reservations (Booking.com, Airbnb, Expedia), without
// changing availability; they then reach Domits like new bookings. Airbnb takes one listing per call.
describe("ChannexProviderClient.loadFutureReservations", () => {
  useMockedFetch();
  let client;

  beforeEach(() => {
    client = new ChannexProviderClient();
  });

  test("asks Channex to load the channel's future reservations, without a body for a whole channel", async () => {
    global.fetch.mockResolvedValue(jsonResponse(200, { meta: { message: "Success" } }));

    expect(await client.loadFutureReservations(CREDENTIALS, "channel-1")).toEqual({ success: true });
    const [url, request] = global.fetch.mock.calls[0];
    expect(new URL(String(url)).pathname).toBe("/api/v1/channels/channel-1/execute/load_future_reservations");
    expect(request).toMatchObject({ method: "POST", headers: { "user-api-key": "test-api-key" } });
    expect(request.body).toBeUndefined();
  });

  test("sends the Airbnb listing id when one listing is loaded", async () => {
    global.fetch.mockResolvedValue(jsonResponse(200, {}));

    await client.loadFutureReservations(CREDENTIALS, "channel-1", { listingId: "111" });

    expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual({ listing_id: "111" });
  });

  test("refuses without an API key or a channel id, calling nothing", async () => {
    expect(await client.loadFutureReservations({}, "channel-1")).toMatchObject({ errorCode: "MISSING_API_KEY" });
    expect(await client.loadFutureReservations(CREDENTIALS, "")).toMatchObject({ errorCode: "MISSING_CHANNEL_ID" });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test.each([
    [422, false],
    [429, true],
    [503, true],
  ])("a %s answer is a failure, retryable: %s", async (status, retryable) => {
    global.fetch.mockResolvedValue(jsonResponse(status, { errors: { code: "some_code", title: "Some title" } }));

    expect(await client.loadFutureReservations(CREDENTIALS, "channel-1")).toEqual({
      success: false,
      retryable,
      errorCode: "some_code",
      errorMessage: "Some title",
    });
  });

  test("a network error is retryable", async () => {
    global.fetch.mockRejectedValue(new Error("socket hang up"));

    expect(await client.loadFutureReservations(CREDENTIALS, "channel-1")).toMatchObject({
      success: false,
      retryable: true,
      errorCode: "CHANNEX_LOAD_RESERVATIONS_REQUEST_FAILED",
    });
  });
});

// The channel's `actions` say which actions Channex offers for it, so the caller only asks for an import where
// the OTA supports one (the docs name Booking.com, Airbnb and Expedia, not Vrbo).
describe("ChannexProviderClient.getChannel actions", () => {
  useMockedFetch();

  test("reads the actions the channel offers, and none when Channex lists none", async () => {
    const client = new ChannexProviderClient();
    const channelBody = (attributes) => ({ data: { id: "channel-1", type: "channel", attributes } });
    global.fetch
      .mockResolvedValueOnce(jsonResponse(200, channelBody({ channel: "BDC", actions: ["load_future_reservations"] })))
      .mockResolvedValueOnce(jsonResponse(200, channelBody({ channel: "VRBO" })));

    expect((await client.getChannel(CREDENTIALS, "channel-1")).channel.actions).toEqual(["load_future_reservations"]);
    expect((await client.getChannel(CREDENTIALS, "channel-1")).channel.actions).toEqual([]);
  });
});
