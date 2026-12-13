const { ChannexProviderClient, CREDENTIALS, jsonResponse, useMockedFetch } = require("./channexProviderClientTestUtils.js");

// Design note D5 (#506): one Channex channel can carry several listings (an Airbnb channel always does), so the
// disconnect worker takes one listing off the channel instead of deactivating it. Channex docs (Channel API):
// GET /channels/{id} has `properties` (property ids) and `rate_plans` (mappings: id, rate_plan_id, settings);
// PUT /channels/{id} replaces the mapping set as a whole, and a mapping sent with settings null is removed.
// The exact shapes are checked on staging (section 9); the parsing stays in the client only.
const channelBody = (attributes) => ({ data: { id: "channel-1", type: "channel", attributes } });

describe("ChannexProviderClient.getChannel", () => {
  useMockedFetch();
  let client;

  beforeEach(() => {
    client = new ChannexProviderClient();
  });

  test("reads one channel with its properties and rate plan mappings", async () => {
    global.fetch.mockResolvedValue(
      jsonResponse(
        200,
        channelBody({
          channel: "ABB",
          is_active: true,
          properties: ["property-1", "property-2"],
          rate_plans: [
            { id: "mapping-1", rate_plan_id: "rate-1", settings: { listing_id: "111" } },
            { id: "mapping-2", rate_plan_id: "rate-2", settings: { listing_id: "222" } },
          ],
        })
      )
    );

    expect(await client.getChannel(CREDENTIALS, "channel-1")).toEqual({
      success: true,
      channel: {
        channexChannelId: "channel-1",
        channelCode: "ABB",
        isActive: true,
        propertyIds: ["property-1", "property-2"],
        ratePlanMappings: [
          { id: "mapping-1", ratePlanId: "rate-1", settings: { listing_id: "111" } },
          { id: "mapping-2", ratePlanId: "rate-2", settings: { listing_id: "222" } },
        ],
        actions: [],
      },
    });
    const [url, request] = global.fetch.mock.calls[0];
    expect(new URL(String(url)).pathname).toBe("/api/v1/channels/channel-1");
    expect(request).toMatchObject({ method: "GET", headers: { "user-api-key": "test-api-key" } });
  });

  test("a channel without properties or mappings reads as empty lists", async () => {
    global.fetch.mockResolvedValue(jsonResponse(200, channelBody({ channel: "BDC", is_active: false })));

    const { channel } = await client.getChannel(CREDENTIALS, "channel-1");

    expect(channel).toMatchObject({ propertyIds: [], ratePlanMappings: [] });
  });

  test("refuses without an API key or a channel id, calling nothing", async () => {
    expect(await client.getChannel({}, "channel-1")).toMatchObject({ success: false, errorCode: "MISSING_API_KEY" });
    expect(await client.getChannel(CREDENTIALS, "")).toMatchObject({ success: false, errorCode: "MISSING_CHANNEL_ID" });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test.each([
    ["a 404", 404, {}, false, "CHANNEX_CHANNEL_404"],
    ["a 503", 503, {}, true, "CHANNEX_CHANNEL_503"],
    ["a 200 without data", 200, { data: null }, false, "CHANNEX_CHANNEL_INVALID_RESPONSE"],
  ])("%s is a failure", async (_label, status, body, retryable, errorCode) => {
    global.fetch.mockResolvedValue(jsonResponse(status, body));

    expect(await client.getChannel(CREDENTIALS, "channel-1")).toEqual({ success: false, retryable, errorCode });
  });

  test("a hanging call times out and can be retried", async () => {
    global.fetch = jest.fn(
      (_url, { signal }) =>
        new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))))
    );

    expect(await client.getChannel(CREDENTIALS, "channel-1", { requestTimeoutMs: 5 })).toEqual({
      success: false,
      retryable: true,
      errorCode: "CHANNEX_CHANNEL_TIMEOUT",
    });
  });
});

describe("ChannexProviderClient.updateChannel", () => {
  useMockedFetch();
  let client;

  beforeEach(() => {
    client = new ChannexProviderClient();
  });

  test("sends the channel code, the property list and the whole mapping set", async () => {
    global.fetch.mockResolvedValue(jsonResponse(200, channelBody({})));

    const result = await client.updateChannel(CREDENTIALS, "channel-1", {
      channelCode: "ABB",
      propertyIds: ["property-2"],
      ratePlanMappings: [
        { id: "mapping-1", ratePlanId: "rate-1", settings: null },
        { id: "mapping-2", ratePlanId: "rate-2", settings: { listing_id: "222" } },
      ],
    });

    expect(result).toEqual({ success: true });
    const [url, request] = global.fetch.mock.calls[0];
    expect(new URL(String(url)).pathname).toBe("/api/v1/channels/channel-1");
    expect(request).toMatchObject({ method: "PUT", headers: { "user-api-key": "test-api-key" } });
    expect(JSON.parse(request.body)).toEqual({
      channel: {
        channel: "ABB",
        properties: ["property-2"],
        rate_plans: [
          { id: "mapping-1", rate_plan_id: "rate-1", settings: null },
          { id: "mapping-2", rate_plan_id: "rate-2", settings: { listing_id: "222" } },
        ],
      },
    });
  });

  // Channex keeps what is left out: no properties sent keeps the properties, no rate_plans keeps the mappings.
  test("leaves out the parts it was not asked to change", async () => {
    global.fetch.mockResolvedValue(jsonResponse(200, channelBody({})));

    await client.updateChannel(CREDENTIALS, "channel-1", { channelCode: "BDC", propertyIds: ["property-2"] });

    expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual({
      channel: { channel: "BDC", properties: ["property-2"] },
    });
  });

  test("refuses without an API key, a channel id or a channel code, calling nothing", async () => {
    const change = { channelCode: "BDC", propertyIds: [] };
    expect(await client.updateChannel({}, "channel-1", change)).toMatchObject({ errorCode: "MISSING_API_KEY" });
    expect(await client.updateChannel(CREDENTIALS, "", change)).toMatchObject({ errorCode: "MISSING_CHANNEL_ID" });
    expect(await client.updateChannel(CREDENTIALS, "channel-1", { propertyIds: [] })).toMatchObject({
      errorCode: "MISSING_CHANNEL_CODE",
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test.each([
    [422, false],
    [429, true],
    [500, true],
  ])("a %s answer is a failure, retryable: %s", async (status, retryable) => {
    global.fetch.mockResolvedValue(jsonResponse(status, { errors: { code: "some_code", title: "Some title" } }));

    expect(await client.updateChannel(CREDENTIALS, "channel-1", { channelCode: "BDC", propertyIds: [] })).toEqual({
      success: false,
      retryable,
      errorCode: "some_code",
      errorMessage: "Some title",
    });
  });

  test("a network error is retryable", async () => {
    global.fetch.mockRejectedValue(new Error("socket hang up"));

    expect(await client.updateChannel(CREDENTIALS, "channel-1", { channelCode: "BDC", propertyIds: [] })).toMatchObject({
      success: false,
      retryable: true,
      errorCode: "CHANNEX_CHANNEL_UPDATE_REQUEST_FAILED",
    });
  });
});
