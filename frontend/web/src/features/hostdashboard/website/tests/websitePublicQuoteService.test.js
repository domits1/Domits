import { PROPERTY_API_BASE } from "../../hostproperty/constants";
import {
  WEBSITE_PUBLIC_QUOTE_CLIENT_ERROR_CODES,
  WEBSITE_QUOTE_BATCH_SIZE,
  WEBSITE_QUOTE_PARALLEL_REQUESTS,
  WebsitePublicQuoteError,
  requestPublicWebsiteQuote,
  requestPublicWebsiteQuotes,
} from "../services/websitePublicQuoteService";

const QUOTE_REQUEST = {
  siteId: "site-1",
  checkIn: "2026-10-01",
  checkOut: "2026-10-05",
  guests: 2,
  sessionId: "visitor-1",
};

const QUOTE_RESPONSE = {
  quoteId: "quote_1",
  siteId: "site-1",
  propertyId: "property-1",
  timezone: null,
  checkIn: "2026-10-01",
  checkOut: "2026-10-05",
  nights: 4,
  guestCount: 2,
  availability: { isAvailable: true, bookableFrom: "2026-10-01", bookableUntil: "2026-10-31", minimumStay: 2, maximumStay: null },
  priceBreakdown: { currency: "EUR", nightlyBaseTotal: 76000, cleaningFee: 5000, discounts: [], taxes: [], fees: [], total: 81000 },
  policiesApplied: ["minimum_stay", "availability_window"],
  expiresAt: "2026-10-01T10:30:00.000Z",
  quoteToken: "qtok_abc",
};

const mockFetchResponse = ({ ok = true, status = 200, body = "" } = {}) => {
  global.fetch = jest.fn().mockResolvedValue({
    ok,
    status,
    text: () => Promise.resolve(typeof body === "string" ? body : JSON.stringify(body)),
  });
};

const expectQuoteError = async (promise, code) => {
  await expect(promise).rejects.toBeInstanceOf(WebsitePublicQuoteError);
  await expect(promise).rejects.toMatchObject({ code });
};

describe("requestPublicWebsiteQuote", () => {
  afterEach(() => {
    delete global.fetch;
    globalThis.localStorage.clear();
  });

  it("posts the design-pack request body without any auth header", async () => {
    globalThis.localStorage.setItem("CognitoIdentityServiceProvider.abc.user.accessToken", "host-token");
    mockFetchResponse({ body: QUOTE_RESPONSE });

    await requestPublicWebsiteQuote(QUOTE_REQUEST);

    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe(`${PROPERTY_API_BASE}/website/public/quote`);
    expect(options.method).toBe("POST");
    expect(options.cache).toBe("no-store");
    expect(options.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(options.body)).toEqual({
      siteId: "site-1",
      checkIn: "2026-10-01",
      checkOut: "2026-10-05",
      guests: 2,
      currency: "EUR",
      session: { sessionId: "visitor-1", source: "standalone_site" },
    });
  });

  it("sends the property id of another property", async () => {
    mockFetchResponse({ body: { ...QUOTE_RESPONSE, propertyId: "property-b" } });

    await requestPublicWebsiteQuote({ ...QUOTE_REQUEST, propertyId: "property-b" });

    expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toMatchObject({ propertyId: "property-b" });
  });

  it("refuses a quote of another property than the one asked for", async () => {
    mockFetchResponse({ body: QUOTE_RESPONSE });

    await expectQuoteError(
      requestPublicWebsiteQuote({ ...QUOTE_REQUEST, propertyId: "property-b" }),
      WEBSITE_PUBLIC_QUOTE_CLIENT_ERROR_CODES.PROPERTY_NOT_FOUND
    );
  });

  it("returns the normalized quote on success", async () => {
    mockFetchResponse({ body: QUOTE_RESPONSE });

    const quote = await requestPublicWebsiteQuote(QUOTE_REQUEST);

    expect(quote).toMatchObject({
      quoteId: "quote_1",
      nights: 4,
      guestCount: 2,
      priceBreakdown: { total: 81000, nightlyBaseTotal: 76000, cleaningFee: 5000, currency: "EUR" },
      expiresAt: "2026-10-01T10:30:00.000Z",
      quoteToken: "qtok_abc",
    });
  });

  it("surfaces the endpoint's error code, message, status and requestId", async () => {
    mockFetchResponse({
      ok: false,
      status: 409,
      body: { error: { code: "unavailable_dates", message: "The selected dates are not available.", requestId: "req-9" } },
    });

    const promise = requestPublicWebsiteQuote(QUOTE_REQUEST);
    await expectQuoteError(promise, "unavailable_dates");
    await expect(promise).rejects.toMatchObject({
      status: 409,
      message: "The selected dates are not available.",
      requestId: "req-9",
    });
  });

  it("maps an API Gateway throttle response to rate_limited", async () => {
    mockFetchResponse({ ok: false, status: 429, body: { message: "Too Many Requests" } });

    await expectQuoteError(requestPublicWebsiteQuote(QUOTE_REQUEST), WEBSITE_PUBLIC_QUOTE_CLIENT_ERROR_CODES.RATE_LIMITED);
  });

  it("maps a non-JSON failure body to unexpected_response", async () => {
    mockFetchResponse({ ok: false, status: 502, body: "<html>Bad Gateway</html>" });

    await expectQuoteError(
      requestPublicWebsiteQuote(QUOTE_REQUEST),
      WEBSITE_PUBLIC_QUOTE_CLIENT_ERROR_CODES.UNEXPECTED_RESPONSE
    );
  });

  it("maps a success body that is not a quote to unexpected_response", async () => {
    mockFetchResponse({ body: { hello: "world" } });

    await expectQuoteError(
      requestPublicWebsiteQuote(QUOTE_REQUEST),
      WEBSITE_PUBLIC_QUOTE_CLIENT_ERROR_CODES.UNEXPECTED_RESPONSE
    );
  });

  it("maps a network failure to network_error", async () => {
    global.fetch = jest.fn().mockRejectedValue(new TypeError("Failed to fetch"));

    await expectQuoteError(requestPublicWebsiteQuote(QUOTE_REQUEST), WEBSITE_PUBLIC_QUOTE_CLIENT_ERROR_CODES.NETWORK_ERROR);
  });

  it("lets an abort propagate untouched so callers can ignore it", async () => {
    const abortError = new Error("aborted");
    abortError.name = "AbortError";
    global.fetch = jest.fn().mockRejectedValue(abortError);

    await expect(requestPublicWebsiteQuote(QUOTE_REQUEST)).rejects.toBe(abortError);
  });
});

describe("requestPublicWebsiteQuotes", () => {
  const BATCH_REQUEST = { ...QUOTE_REQUEST, propertyIds: ["property-1", "property-2", "__proto__"] };
  const quoteOf = (propertyId) => ({ ...QUOTE_RESPONSE, propertyId });
  const answerWith = (quotes, siteId = "site-1") => mockFetchResponse({ body: { siteId, quotes } });

  afterEach(() => {
    delete global.fetch;
  });

  it("asks for every property in one request and reads each answer by its property id", async () => {
    answerWith([
      { propertyId: "property-2", error: { code: "unavailable_dates", message: "Not available." } },
      { propertyId: "__proto__", quote: quoteOf("__proto__") },
      { propertyId: "property-1", quote: quoteOf("property-1") },
      { propertyId: "property-1", error: { code: "internal_error", message: "" } },
      { quote: quoteOf("property-3") },
      null,
    ]);

    const answers = await requestPublicWebsiteQuotes(BATCH_REQUEST);

    expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toMatchObject({
      siteId: "site-1",
      propertyIds: ["property-1", "property-2", "__proto__"],
      guests: 2,
    });
    expect([...answers.keys()]).toEqual(["property-2", "__proto__", "property-1"]);
    expect(answers.get("property-1").quote).toMatchObject({ propertyId: "property-1", nights: 4 });
    expect(answers.get("__proto__").quote.propertyId).toBe("__proto__");
    expect(answers.get("property-2")).toEqual({ error: { code: "unavailable_dates", message: "Not available." } });
  });

  it.each([
    ["a quote of another property", { propertyId: "property-1", quote: quoteOf("property-2") }],
    [
      "a quote in another currency",
      { propertyId: "property-1", quote: { ...QUOTE_RESPONSE, priceBreakdown: { total: 1, currency: "EURO" } } },
    ],
    ["an empty total", { propertyId: "property-1", quote: { ...QUOTE_RESPONSE, priceBreakdown: { total: "" } } }],
    ["an error without a code", { propertyId: "property-1", error: { message: "Nope" } }],
  ])("answers unexpected_response for %s", async (_, entry) => {
    answerWith([entry]);

    const answers = await requestPublicWebsiteQuotes(BATCH_REQUEST);

    expect(answers.get("property-1").error.code).toBe(WEBSITE_PUBLIC_QUOTE_CLIENT_ERROR_CODES.UNEXPECTED_RESPONSE);
  });

  const propertyIdsUpTo = (count) => Array.from({ length: count }, (_, index) => `property-${index + 1}`);
  const answerEveryRequest = (answerFor) => {
    const state = { running: 0, mostAtOnce: 0 };
    global.fetch = jest.fn(async (_url, { body }) => {
      state.running += 1;
      state.mostAtOnce = Math.max(state.mostAtOnce, state.running);
      await new Promise((resolve) => setTimeout(resolve, 0));
      state.running -= 1;
      const { propertyIds } = JSON.parse(body);
      const quotes = propertyIds.map((propertyId) => ({ propertyId, quote: quoteOf(propertyId) }));
      return answerFor(propertyIds, {
        ok: true,
        status: 200,
        text: () => Promise.resolve(JSON.stringify({ siteId: "site-1", quotes })),
      });
    });
    return state;
  };

  it(`asks for at most ${WEBSITE_QUOTE_BATCH_SIZE} properties per request and ${WEBSITE_QUOTE_PARALLEL_REQUESTS} requests at a time`, async () => {
    const state = answerEveryRequest((_propertyIds, response) => response);
    const propertyIds = propertyIdsUpTo(100);

    const answers = await requestPublicWebsiteQuotes({ ...QUOTE_REQUEST, propertyIds });

    const askedIds = global.fetch.mock.calls.map(([, { body }]) => JSON.parse(body).propertyIds);
    expect(askedIds.map((ids) => ids.length)).toEqual([12, 12, 12, 12, 12, 12, 12, 12, 4]);
    expect(askedIds.flat()).toEqual(propertyIds);
    expect(state.mostAtOnce).toBe(WEBSITE_QUOTE_PARALLEL_REQUESTS);
    expect([...answers.keys()].sort()).toEqual([...propertyIds].sort());
  });

  it("answers the properties of a failed request with its error and keeps the answers of the others", async () => {
    answerEveryRequest((propertyIds, response) =>
      propertyIds.includes("property-13") ? Promise.reject(new TypeError("Failed to fetch")) : response
    );

    const answers = await requestPublicWebsiteQuotes({ ...QUOTE_REQUEST, propertyIds: propertyIdsUpTo(30) });

    expect(answers.get("property-13")).toEqual({
      error: {
        code: WEBSITE_PUBLIC_QUOTE_CLIENT_ERROR_CODES.NETWORK_ERROR,
        message: "The quote request could not reach the server.",
      },
    });
    expect(answers.get("property-24").error.code).toBe(WEBSITE_PUBLIC_QUOTE_CLIENT_ERROR_CODES.NETWORK_ERROR);
    expect(answers.get("property-12").quote.propertyId).toBe("property-12");
    expect(answers.get("property-25").quote.propertyId).toBe("property-25");
  });

  it("keeps only the answers of the properties a request asked for", async () => {
    const unasked = { propertyId: "property-99", error: { code: "unavailable_dates", message: "" } };
    answerEveryRequest((propertyIds, response) => ({
      ...response,
      text: async () => {
        const answer = JSON.parse(await response.text());
        return JSON.stringify({ ...answer, quotes: [...answer.quotes, unasked] });
      },
    }));

    const answers = await requestPublicWebsiteQuotes({ ...QUOTE_REQUEST, propertyIds: propertyIdsUpTo(20) });

    expect(answers.has("property-99")).toBe(false);
    expect(answers.size).toBe(20);
  });

  it("fails the search when every request fails", async () => {
    answerEveryRequest(() => Promise.reject(new TypeError("Failed to fetch")));

    await expectQuoteError(
      requestPublicWebsiteQuotes({ ...QUOTE_REQUEST, propertyIds: propertyIdsUpTo(30) }),
      WEBSITE_PUBLIC_QUOTE_CLIENT_ERROR_CODES.NETWORK_ERROR
    );
  });

  it.each([
    ["another site", { siteId: "site-2", quotes: [] }],
    ["a single quote", QUOTE_RESPONSE],
  ])("fails the whole request for an answer of %s", async (_, body) => {
    mockFetchResponse({ body });

    await expectQuoteError(
      requestPublicWebsiteQuotes(BATCH_REQUEST),
      WEBSITE_PUBLIC_QUOTE_CLIENT_ERROR_CODES.UNEXPECTED_RESPONSE
    );
  });
});
