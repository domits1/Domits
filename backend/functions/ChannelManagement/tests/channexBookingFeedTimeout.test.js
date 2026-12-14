import ChannexProviderClient from "../../.shared/channelManagement/providers/channex/providerClient.js";

const CREDENTIALS = { apiKey: "test-key" };
const FEED = { externalPropertyId: "channex-property-1" };

// A fetch that only ends when its request is aborted, like a Channex that never answers.
const hangingFetch = () =>
  jest.fn(
    (url, { signal }) =>
      new Promise((resolve, reject) => {
        signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      })
  );

describe("Channex booking feed timeout", () => {
  const realFetch = global.fetch;

  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    global.fetch = realFetch;
  });

  // The booking poll polls listing after listing; one feed request that never answers would
  // otherwise use up the whole Lambda run (11 Dec 2026, 10:11 UTC).
  test("gives up on a feed request that does not answer within 8 seconds", async () => {
    global.fetch = hangingFetch();
    const pending = new ChannexProviderClient().listBookingRevisionFeed(CREDENTIALS, FEED);

    await jest.advanceTimersByTimeAsync(8_000);
    const result = await pending;

    expect(result.success).toBe(false);
    expect(result.timedOut).toBe(true);
    expect(result.errorMessage).toMatch(/8000 ms/);
  });

  // A poll that imports missed bookings fetches and acknowledges each one; those calls must not hang either.
  test("gives up on fetching one booking revision after 8 seconds", async () => {
    global.fetch = hangingFetch();
    const pending = new ChannexProviderClient().getBookingRevision(CREDENTIALS, "revision-1");

    await jest.advanceTimersByTimeAsync(8_000);
    const result = await pending;

    expect(result.success).toBe(false);
    expect(result.timedOut).toBe(true);
  });

  test("gives up on acknowledging a booking revision after 8 seconds", async () => {
    global.fetch = hangingFetch();
    const pending = new ChannexProviderClient().acknowledgeBookingRevision(CREDENTIALS, "revision-1");

    await jest.advanceTimersByTimeAsync(8_000);
    const result = await pending;

    expect(result.success).toBe(false);
    expect(result.timedOut).toBe(true);
  });

  test("still returns the revisions when Channex answers in time", async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ data: [{ id: "revision-1", attributes: {} }], meta: { total: 1 } }),
    }));

    const result = await new ChannexProviderClient().listBookingRevisionFeed(CREDENTIALS, FEED);

    expect(result.success).toBe(true);
    expect(result.revisions.map((revision) => revision.revisionId)).toEqual(["revision-1"]);
  });
});
