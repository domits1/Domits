const { ChannexProviderClient, CREDENTIALS, jsonResponse, useMockedFetch } = require("./channexProviderClientTestUtils.js");

// Design note D5 (#506): the outbox worker switches an OTA off after the dates are closed.
// Channex docs: POST /channels/{id}/deactivate, no body, 200 with only a message; deactivating an inactive
// channel succeeds without changes, so the worker can safely send it again after a timeout.
describe("ChannexProviderClient.deactivateChannel", () => {
  useMockedFetch();
  let client;

  beforeEach(() => {
    client = new ChannexProviderClient();
  });

  test("asks Channex to deactivate exactly that channel", async () => {
    global.fetch.mockResolvedValue(jsonResponse(200, { meta: { message: "Success" } }));

    expect(await client.deactivateChannel(CREDENTIALS, "channel-1")).toEqual({ success: true });

    const [url, request] = global.fetch.mock.calls[0];
    expect(new URL(String(url)).pathname).toBe("/api/v1/channels/channel-1/deactivate");
    expect(request).toMatchObject({ method: "POST", headers: { "user-api-key": "test-api-key" } });
  });

  test("refuses without an API key or a channel id, calling nothing", async () => {
    expect(await client.deactivateChannel({}, "channel-1")).toMatchObject({ success: false, errorCode: "MISSING_API_KEY" });
    expect(await client.deactivateChannel(CREDENTIALS, " ")).toMatchObject({ success: false, errorCode: "MISSING_CHANNEL_ID" });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  // The worker retries only what can pass on a later try. A 404 (channel removed) or a 422 (Channex
  // refuses, e.g. an Airbnb channel that still has rate plan mappings) fails the same way every time.
  test.each([
    [404, false],
    [422, false],
    [429, true],
    [503, true],
  ])("a %s answer is a failure, retryable: %s", async (status, retryable) => {
    global.fetch.mockResolvedValue(jsonResponse(status, { errors: { code: "some_code", title: "Some title" } }));

    expect(await client.deactivateChannel(CREDENTIALS, "channel-1")).toEqual({
      success: false,
      retryable,
      errorCode: "some_code",
      errorMessage: "Some title",
    });
  });

  test("an error answer without a body gets a code with the status", async () => {
    global.fetch.mockResolvedValue(jsonResponse(500, {}));

    expect(await client.deactivateChannel(CREDENTIALS, "channel-1")).toMatchObject({
      success: false,
      retryable: true,
      errorCode: "CHANNEX_DEACTIVATE_500",
    });
  });

  test("a network error or a hanging call is retryable", async () => {
    global.fetch.mockRejectedValueOnce(new Error("socket hang up"));
    expect(await client.deactivateChannel(CREDENTIALS, "channel-1")).toMatchObject({
      success: false,
      retryable: true,
      errorCode: "CHANNEX_DEACTIVATE_REQUEST_FAILED",
    });

    global.fetch = jest.fn(
      (_url, { signal }) =>
        new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))))
    );
    expect(await client.deactivateChannel(CREDENTIALS, "channel-1", { requestTimeoutMs: 5 })).toMatchObject({
      success: false,
      retryable: true,
      errorCode: "CHANNEX_DEACTIVATE_TIMEOUT",
    });
  });
});
