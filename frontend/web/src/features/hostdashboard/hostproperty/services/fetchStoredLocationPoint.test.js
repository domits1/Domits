import { fetchStoredLocationPoint } from "./hostPropertyApi";

jest.mock("../../../../services/getAccessToken", () => ({
  getAccessToken: jest.fn(() => "test-token"),
}));

const answer = (body, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body });

describe("fetchStoredLocationPoint", () => {
  beforeEach(() => {
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("reads the point of the property from the host route", async () => {
    global.fetch = jest.fn().mockResolvedValue(answer({ location: { latitude: -8.5069123, longitude: 115.2625987 } }));

    await expect(fetchStoredLocationPoint("property-1")).resolves.toEqual({
      latitude: -8.5069123,
      longitude: 115.2625987,
    });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining("/hostDashboard/single?property=property-1"),
      expect.objectContaining({ method: "GET" })
    );
  });

  it.each([
    ["no point is stored", { location: { latitude: null, longitude: null } }],
    ["there is no location", {}],
    ["the point is a string", { location: { latitude: "52.37", longitude: "4.89" } }],
    ["the point is outside the globe", { location: { latitude: 95, longitude: 4.89 } }],
  ])("gives null when %s", async (_label, body) => {
    global.fetch = jest.fn().mockResolvedValue(answer(body));

    await expect(fetchStoredLocationPoint("property-1")).resolves.toBeNull();
  });

  // null means "no point is stored". A failed read is not that, and the editor must not tell the host the
  // address could not be placed when the read itself failed.
  it.each([
    ["the answer is an error", () => jest.fn().mockResolvedValue(answer({}, false))],
    ["the network fails", () => jest.fn().mockRejectedValue(new TypeError("Failed to fetch"))],
  ])("says it failed, and logs it, when %s", async (_label, buildFetch) => {
    global.fetch = buildFetch();

    await expect(fetchStoredLocationPoint("property-1")).resolves.toEqual({ failed: true });
    expect(console.error).toHaveBeenCalled();
  });
});
