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

  // Showing the old pin next to a changed address would put the stale point back, so a failure shows the note.
  it.each([
    ["the answer is an error", () => jest.fn().mockResolvedValue(answer({}, false))],
    ["the network fails", () => jest.fn().mockRejectedValue(new TypeError("Failed to fetch"))],
  ])("gives null, and logs it, when %s", async (_label, buildFetch) => {
    global.fetch = buildFetch();

    await expect(fetchStoredLocationPoint("property-1")).resolves.toBeNull();
    expect(console.error).toHaveBeenCalled();
  });
});
