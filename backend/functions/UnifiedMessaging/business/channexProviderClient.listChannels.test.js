const {
  ChannexProviderClient,
  CREDENTIALS,
  jsonResponse,
  useMockedFetch,
} = require("./channexProviderClientTestUtils.js");

// Design note D7 (#506): Channex is the source of truth for which OTAs a property is connected to and
// whether they are active (Channex docs: GET /channels, filter[property_id], attribute `channel` is the
// adapter code, `is_active` the state). Only the OTAs Domits supports are returned, with Domits' codes.
const channel = (id, code, isActive) => ({ id, type: "channel", attributes: { channel: code, is_active: isActive } });

describe("ChannexProviderClient.listChannels", () => {
  useMockedFetch();
  let client;

  beforeEach(() => {
    client = new ChannexProviderClient();
  });

  test("asks Channex for the channels of one property", async () => {
    global.fetch.mockResolvedValue(jsonResponse(200, { data: [] }));

    await client.listChannels(CREDENTIALS, "property-1");

    const [url, request] = global.fetch.mock.calls[0];
    const parsed = new URL(String(url));
    expect(parsed.pathname).toBe("/api/v1/channels");
    expect(parsed.searchParams.get("filter[property_id]")).toBe("property-1");
    expect(request).toMatchObject({ method: "GET", headers: { "user-api-key": "test-api-key" } });
  });

  // Checked on Channex staging, 7 Dec: the Channels API returns the adapter codes "BookingCom" and "AirBNB", not
  // the iframe's short codes. Vrbo is not offered on staging, so its likely names are all accepted.
  test("reads the adapter codes the Channels API really returns", async () => {
    global.fetch.mockResolvedValue(
      jsonResponse(200, {
        data: [
          channel("c1", "BookingCom", true),
          channel("c2", "AirBNB", false),
          channel("c3", "VRBO", true),
          channel("c4", "HomeAway", true),
        ],
      })
    );

    expect((await client.listChannels(CREDENTIALS, "property-1")).channels).toEqual([
      { channexChannelId: "c1", otaCode: "BookingCom", isActive: true },
      { channexChannelId: "c2", otaCode: "Airbnb", isActive: false },
      { channexChannelId: "c3", otaCode: "Vrbo", isActive: true },
      { channexChannelId: "c4", otaCode: "Vrbo", isActive: true },
    ]);
  });

  test("returns Booking.com, Airbnb and Vrbo with Domits' codes and whether they are active", async () => {
    global.fetch.mockResolvedValue(
      jsonResponse(200, {
        data: [channel("c1", "BDC", true), channel("c2", "ABB", false), channel("c3", "VRB", true)],
      })
    );

    expect(await client.listChannels(CREDENTIALS, "property-1")).toEqual({
      success: true,
      channels: [
        { channexChannelId: "c1", otaCode: "BookingCom", isActive: true },
        { channexChannelId: "c2", otaCode: "Airbnb", isActive: false },
        { channexChannelId: "c3", otaCode: "Vrbo", isActive: true },
      ],
    });
  });

  // #4322: the adapter codes come from the Channex channel API examples; the short codes are the iframe's.
  test.each([
    ["Expedia", "Expedia"],
    ["EXP", "Expedia"],
    ["Agoda", "Agoda"],
    ["AGO", "Agoda"],
    ["CTrip", "TripCom"],
    ["Ctrip", "TripCom"],
    ["CTP", "TripCom"],
    ["HopperHomes", "HopperHomes"],
    ["HOPH", "HopperHomes"],
    ["HPH", "HopperHomes"],
  ])("reads the Channex code %p as the platform %p", async (channexCode, otaCode) => {
    global.fetch.mockResolvedValue(jsonResponse(200, { data: [channel("c1", channexCode, true)] }));

    const { channels } = await client.listChannels(CREDENTIALS, "property-1");

    expect(channels).toEqual([{ channexChannelId: "c1", otaCode, isActive: true }]);
  });

  // The iframe only offers the supported platforms, but a channel set up another way must not break the tab. It is
  // logged, so a code Domits does not know yet shows up instead of a card silently missing. Hopper (HOP) is
  // Hopper's hotel channel, not Hopper Homes.
  test("leaves out channels Domits does not support, and logs their code", async () => {
    global.fetch.mockResolvedValue(
      jsonResponse(200, { data: [channel("c1", "BDC", true), channel("c9", "Hopper", true)] })
    );
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});

    const { channels } = await client.listChannels(CREDENTIALS, "property-1");

    expect(channels.map((row) => row.otaCode)).toEqual(["BookingCom"]);
    expect(JSON.parse(warn.mock.calls[0][0])).toMatchObject({
      event: "CHANNEX_UNKNOWN_CHANNEL_CODE",
      channexChannelId: "c9",
      channelCode: "Hopper",
    });
    warn.mockRestore();
  });

  test("an is_active that is not a boolean is passed on as unknown", async () => {
    global.fetch.mockResolvedValue(jsonResponse(200, { data: [channel("c1", "BDC", "yes")] }));

    const { channels } = await client.listChannels(CREDENTIALS, "property-1");

    expect(channels[0].isActive).toBeNull();
  });

  test("refuses without an API key or a property, calling nothing", async () => {
    expect(await client.listChannels({}, "property-1")).toMatchObject({ success: false, errorCode: "MISSING_API_KEY" });
    expect(await client.listChannels(CREDENTIALS, "")).toMatchObject({
      success: false,
      errorCode: "MISSING_PROPERTY_ID",
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test.each([
    ["an error status", () => global.fetch.mockResolvedValue(jsonResponse(500, {}))],
    ["an answer without a data list", () => global.fetch.mockResolvedValue(jsonResponse(200, { data: null }))],
  ])("%s is a failure, so the tab can show the channels as unknown", async (_label, answer) => {
    answer();

    expect(await client.listChannels(CREDENTIALS, "property-1")).toMatchObject({ success: false, channels: [] });
  });

  test("a hanging call times out instead of holding the tab", async () => {
    global.fetch = jest.fn(
      (_url, { signal }) =>
        new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))))
    );

    expect(await client.listChannels(CREDENTIALS, "property-1", { requestTimeoutMs: 5 })).toMatchObject({
      success: false,
      errorCode: "CHANNEX_CHANNELS_TIMEOUT",
    });
  });
});
