import { getSiteMinderHotels, isSiteMinderEnabled, linkSiteMinderVilla } from "./siteMinderApi";
import { getIdToken } from "../../../../services/getAccessToken";

jest.mock("../../../../services/getAccessToken", () => ({ getIdToken: jest.fn() }));

const API = "https://siteminder.example.test/default";

const answer = (status, text) => ({ ok: status < 300, status, text: async () => text });
const answerJson = (status, body) => answer(status, JSON.stringify(body));

const originalUrl = process.env.REACT_APP_SITEMINDER_API_URL;

beforeEach(() => {
  process.env.REACT_APP_SITEMINDER_API_URL = `${API}/`;
  getIdToken.mockReset().mockResolvedValue("id-token-1");
  globalThis.fetch = jest.fn();
});

afterAll(() => {
  if (originalUrl === undefined) delete process.env.REACT_APP_SITEMINDER_API_URL;
  else process.env.REACT_APP_SITEMINDER_API_URL = originalUrl;
});

describe("isSiteMinderEnabled", () => {
  test.each([undefined, "", "   "])("is off when the API address is %p", (value) => {
    if (value === undefined) delete process.env.REACT_APP_SITEMINDER_API_URL;
    else process.env.REACT_APP_SITEMINDER_API_URL = value;
    expect(isSiteMinderEnabled()).toBe(false);
  });

  test("is on when the API address is set", () => {
    expect(isSiteMinderEnabled()).toBe(true);
  });
});

describe("getSiteMinderHotels", () => {
  test("asks for the hotels with the id token and returns them", async () => {
    const hotels = [{ hotelCode: "PMSXTEST1", rooms: [], roomsError: null }];
    globalThis.fetch.mockResolvedValue(answerJson(200, { hotels }));

    await expect(getSiteMinderHotels()).resolves.toEqual(hotels);
    expect(globalThis.fetch).toHaveBeenCalledWith(`${API}/integrations/siteminder/hotels`, {
      method: "GET",
      headers: { Authorization: "Bearer id-token-1" },
    });
  });

  test.each([
    {},
    { hotels: "none" },
    { hotels: [null] },
    { hotels: [{ hotelCode: "PMSXTEST1", roomsError: null }] },
    { hotels: [{ rooms: [], roomsError: null }] },
  ])("treats the answer %p as a failure, not as a host without hotels", async (body) => {
    globalThis.fetch.mockResolvedValue(answerJson(200, body));
    await expect(getSiteMinderHotels()).rejects.toMatchObject({ code: "SITEMINDER_REQUEST_FAILED" });
  });

  test("fails without calling the API when the session has ended", async () => {
    getIdToken.mockRejectedValue(new Error("No current user"));
    await expect(getSiteMinderHotels()).rejects.toMatchObject({ code: "SITEMINDER_REQUEST_FAILED" });
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});

describe("linkSiteMinderVilla", () => {
  const link = { hotelCode: "PMSXTEST1", roomTypeCode: "DLX", domitsPropertyId: "villa-1" };

  test("sends the hotel, the room and the villa, and no user id", async () => {
    globalThis.fetch.mockResolvedValue(answerJson(200, { fullSyncQueued: true }));

    await expect(linkSiteMinderVilla({ ...link, userId: "someone-else" })).resolves.toEqual({ fullSyncQueued: true });

    const [url, options] = globalThis.fetch.mock.calls[0];
    expect(url).toBe(`${API}/integrations/siteminder/links`);
    expect(options.method).toBe("POST");
    expect(options.headers).toEqual({ Authorization: "Bearer id-token-1", "Content-Type": "application/json" });
    expect(JSON.parse(options.body)).toEqual(link);
  });

  test.each([{}, { fullSyncQueued: null }, { fullSyncQueued: "yes" }])(
    "does not call the answer %p a link, because it does not say what happens with the availability",
    async (body) => {
      globalThis.fetch.mockResolvedValue(answerJson(200, body));
      await expect(linkSiteMinderVilla(link)).rejects.toMatchObject({ code: "SITEMINDER_REQUEST_FAILED" });
    }
  );

  test("throws the code and status of a refusal", async () => {
    globalThis.fetch.mockResolvedValue(answerJson(409, { code: "SITEMINDER_VILLA_ALREADY_LINKED", message: "no" }));
    await expect(linkSiteMinderVilla(link)).rejects.toMatchObject({
      code: "SITEMINDER_VILLA_ALREADY_LINKED",
      status: 409,
    });
  });

  test.each([
    ["an error page instead of JSON", () => globalThis.fetch.mockResolvedValue(answer(502, "<html>Bad gateway</html>"))],
    ["a success that is not JSON", () => globalThis.fetch.mockResolvedValue(answer(200, "<html></html>"))],
    ["a request that never arrives", () => globalThis.fetch.mockRejectedValue(new TypeError("Failed to fetch"))],
  ])("throws a general code for %s", async (_, arrange) => {
    arrange();
    await expect(linkSiteMinderVilla(link)).rejects.toMatchObject({ code: "SITEMINDER_REQUEST_FAILED" });
  });
});
