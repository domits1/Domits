import ChannexReviewProvider from "../../functions/ReviewSystem/channexReviewProvider.js";

const originalFetch = global.fetch;
const row = (id = "review-1", ota = "AirBNB") => ({
  id,
  type: "review",
  attributes: { id, ota, ota_reservation_id: "00123", overall_score: 9.5 },
  relationships: {
    property: { data: { id: "external-property" } },
    booking: { data: { id: "external-booking" } },
    channel: { data: { id: "external-channel" } },
  },
});

const respond = (status, body, retryAfter = null) => ({
  ok: status === 200,
  status,
  headers: { get: () => retryAfter },
  body: { cancel: jest.fn().mockResolvedValue(undefined) },
  text: async () => JSON.stringify(body),
});

let provider;
let listings;
let credentialStore;
let wait;

beforeEach(() => {
  global.fetch = jest.fn();
  listings = { findListing: jest.fn().mockResolvedValue({ propertyId: "listing", hostId: "host" }) };
  credentialStore = { readSecretOrNull: jest.fn().mockResolvedValue({ apiKey: "test-key" }) };
  wait = jest.fn().mockResolvedValue(undefined);
  provider = new ChannexReviewProvider({ userId: "host", domitsPropertyId: "listing" }, {
    listings,
    accounts: { findByUserIdAndChannel: jest.fn().mockResolvedValue({ id: "account", credentialsRef: "ref" }) },
    props: { findInUseByAccountAndListing: jest.fn().mockResolvedValue({
      status: "ACTIVE", externalPropertyId: "external-property",
    }) },
    credentialStore,
    wait,
  });
});

afterEach(() => {
  global.fetch = originalFetch;
  jest.useRealTimers();
});

test("requests a scoped page and preserves OTA and relationship identifiers", async () => {
  global.fetch.mockResolvedValue(respond(200, {
    data: [row(), row("review-2", "BookingCom"), row("review-3", "Expedia")],
    meta: { page: 2, limit: 3, total: 6 },
  }));
  const result = await provider.getReviews({ page: 2, limit: 3, direction: "asc" });
  expect(result).toMatchObject({ page: 2, limit: 3, total: 6 });
  expect(result.reviews.map((review) => review.source)).toEqual(["airbnb", "booking.com", "expedia"]);
  expect(result.reviews[0]).toMatchObject({
    externalReviewId: "review-1",
    externalReservationId: "00123",
    externalPropertyId: "external-property",
    externalBookingId: "external-booking",
    externalChannelId: "external-channel",
    guestName: null,
    isReplied: null,
    scores: [],
    providerMetadata: { ota: "AirBNB" },
  });
  const [[url, options]] = global.fetch.mock.calls;
  expect(url.pathname).toBe("/api/v1/reviews");
  expect(Object.fromEntries(url.searchParams)).toEqual({
    "filter[property_id]": "external-property",
    "pagination[page]": "2",
    "pagination[limit]": "3",
    "order[received_at]": "asc",
  });
  expect(options).toMatchObject({ redirect: "error", headers: { "user-api-key": "test-key" } });
});

test("retrieves a single review with category scores and reply", async () => {
  const review = row();
  Object.assign(review.attributes, {
    guest_name: "Guest", content: "Great stay", reply: "Thank you", is_replied: true,
    scores: [{ category: "clean", score: 9 }], tags: ["positive"],
    received_at: "2026-12-17T10:00:00", is_hidden: false,
  });
  global.fetch.mockResolvedValue(respond(200, { data: review }));
  await expect(provider.getReview(review.id)).resolves.toMatchObject({
    guestName: "Guest", content: "Great stay", reply: "Thank you", isReplied: true,
    scores: [{ category: "clean", score: 9 }], tags: ["positive"],
    receivedAt: "2026-12-17T10:00:00", overallScore: 9.5,
  });
  expect(global.fetch.mock.calls[0][0].pathname).toBe("/api/v1/reviews/review-1");
});

test("returns an empty page", async () => {
  global.fetch.mockResolvedValue(respond(200, { data: [], meta: { page: 1, limit: 10, total: 0 } }));
  await expect(provider.getReviews()).resolves.toEqual({ reviews: [], page: 1, limit: 10, total: 0 });
});

test.each([null, {}, { data: { ...row(), id: "different-review" } }, { data: { ...row(), attributes: { scores: [null] } } }])("rejects malformed detail data %#", async (body) => {
  global.fetch.mockResolvedValue(respond(200, body));
  await expect(provider.getReview("review-1")).rejects.toMatchObject({
    code: "invalid_response", retryable: false,
  });
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test.each([
  [401, "unauthorized", false, 1],
  [403, "forbidden", false, 1],
  [404, "not_found", false, 1],
  [422, "unprocessable", false, 1],
  [429, "rate_limited", true, 2],
  [503, "provider_error", true, 2],
])("classifies HTTP %i with bounded attempts", async (status, code, retryable, attempts) => {
  const response = respond(status, { errors: { title: "sensitive provider text" } });
  global.fetch.mockResolvedValue(response);
  await expect(provider.getReviews()).rejects.toMatchObject({ status, code, retryable });
  expect(global.fetch).toHaveBeenCalledTimes(attempts);
  expect(response.body.cancel).toHaveBeenCalledTimes(attempts);
});

test("surfaces a long Retry-After without holding the request", async () => {
  global.fetch.mockResolvedValue(respond(429, {}, "60"));
  await expect(provider.getReviews()).rejects.toMatchObject({ code: "rate_limited", retryAfterMs: 60000 });
  expect(wait).not.toHaveBeenCalled();
});

test("classifies a transport failure", async () => {
  global.fetch.mockRejectedValue(new Error("sensitive connection data"));
  await expect(provider.getReviews()).rejects.toMatchObject({ code: "network", retryable: true });
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

test("aborts both attempts on timeout", async () => {
  jest.useFakeTimers();
  global.fetch.mockImplementation((_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
  }));
  const result = expect(provider.getReviews()).rejects.toMatchObject({ code: "timeout", retryable: true });
  await jest.advanceTimersByTimeAsync(10000);
  await result;
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

test("blocks a different host before reading credentials", async () => {
  listings.findListing.mockResolvedValue({ propertyId: "listing", hostId: "different-host" });
  await expect(provider.getReviews()).rejects.toMatchObject({ code: "not_found" });
  expect(credentialStore.readSecretOrNull).not.toHaveBeenCalled();
  expect(global.fetch).not.toHaveBeenCalled();
});

test.each(["detail", "collection"])("blocks a different property in a %s response", async (kind) => {
  const review = row();
  review.relationships.property.data.id = "different-property";
  global.fetch.mockResolvedValue(respond(200, kind === "detail"
    ? { data: review }
    : { data: [review], meta: { page: 1, limit: 10, total: 1 } }));
  const result = kind === "detail" ? provider.getReview(review.id) : provider.getReviews();
  await expect(result).rejects.toMatchObject({ code: "scope_mismatch", retryable: false });
});

test.each([null, { apiKey: "invalid\nkey" }])("reports missing or invalid credentials", async (secret) => {
  credentialStore.readSecretOrNull.mockResolvedValue(secret);
  await expect(provider.getReviews()).rejects.toMatchObject({ code: "configuration", retryable: false });
  expect(global.fetch).not.toHaveBeenCalled();
});
