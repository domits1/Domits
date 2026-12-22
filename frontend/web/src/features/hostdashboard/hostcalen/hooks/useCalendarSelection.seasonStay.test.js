import { act, renderHook, waitFor } from "@testing-library/react";
import { getAccessToken } from "../../../../services/getAccessToken";
import { CALENDAR_SAVE_FAILED_MESSAGE, useCalendarSelection } from "./useCalendarSelection";

jest.mock("../../../../services/getAccessToken", () => ({ getAccessToken: jest.fn() }));

const baseProps = {
  cursor: new Date(Date.UTC(2026, 11, 1)),
  monthGrid: [[new Date(Date.UTC(2026, 11, 1))]],
  selectedPropertyId: "property-1",
  pricingSnapshot: { nightlyRate: 100, weekendRate: 120 },
  availabilityRanges: [],
  externalBlockedDates: new Set(),
  bookedDateKeysByPropertyId: {},
};
const okResponse = (body) => ({ ok: true, status: 200, json: async () => body });
const season = { fromKey: "2026-12-30", untilKey: "2027-01-02", minStay: 3, maxStay: 14 };

const setup = async (props = {}) => {
  const { result } = renderHook(() => useCalendarSelection({ ...baseProps, ...props }));
  await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1));
  return result;
};

const patches = () => global.fetch.mock.calls.filter(([, options]) => options?.method === "PATCH");
const savedOverrides = () => (patches()[0] ? JSON.parse(patches()[0][1].body).overrides : []);

const runSeason = async (result, input = season) => {
  let count;
  await act(async () => {
    count = await result.current.handleSetSeasonStay(input);
  });
  return count;
};

describe("useCalendarSelection setting the stay rules of a season", () => {
  beforeEach(() => {
    getAccessToken.mockReturnValue("token");
    global.fetch = jest.fn(async (_url, options) =>
      okResponse({ overrides: options?.method === "PATCH" ? JSON.parse(options.body).overrides : [] })
    );
  });

  it("sets the minimum and maximum stay of every day, also over a month end, in one request", async () => {
    const result = await setup();

    const count = await runSeason(result);

    expect(count).toBe(4);
    expect(patches()).toHaveLength(1);
    expect(savedOverrides().map((override) => [override.date, override.minStay, override.maxStay])).toEqual([
      [20261230, 3, 14],
      [20261231, 3, 14],
      [20270101, 3, 14],
      [20270102, 3, 14],
    ]);
  });

  it("sets only the minimum stay and leaves the maximum stay of a day as it is", async () => {
    const result = await setup();
    await runSeason(result, { ...season, minStay: "", maxStay: 10 });
    global.fetch.mockClear();

    const count = await runSeason(result, { ...season, minStay: 2, maxStay: "" });

    expect(count).toBe(4);
    expect(savedOverrides().map((override) => [override.minStay, override.maxStay])).toEqual([
      [2, 10],
      [2, 10],
      [2, 10],
      [2, 10],
    ]);
  });

  it("saves nothing without a stay, with a stay below one, or with a maximum below the minimum", async () => {
    const result = await setup();

    expect(await runSeason(result, { ...season, minStay: "", maxStay: "" })).toBe(0);
    expect(await runSeason(result, { ...season, minStay: 0, maxStay: "" })).toBe(0);
    expect(await runSeason(result, { ...season, minStay: 5, maxStay: 3 })).toBe(0);
    expect(patches()).toHaveLength(0);
  });

  it("saves nothing for dates that are not a range", async () => {
    const result = await setup();

    expect(await runSeason(result, { ...season, fromKey: "2027-01-05", untilKey: "2027-01-01" })).toBe(0);
    expect(patches()).toHaveLength(0);
  });

  it("reports that the save failed instead of a count", async () => {
    global.fetch = jest.fn(async (_url, options) =>
      options?.method === "PATCH" ? { ok: false, status: 500, json: async () => ({}) } : okResponse({ overrides: [] })
    );
    jest.spyOn(console, "error").mockImplementation(() => {});
    const result = await setup();

    expect(await runSeason(result)).toBeNull();
    await waitFor(() => expect(result.current.calendarSaveError).toBe(CALENDAR_SAVE_FAILED_MESSAGE));
    console.error.mockRestore();
  });

  it("reports that nothing was saved when there is no session any more", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    const result = await setup();
    getAccessToken.mockReturnValue(null);

    expect(await runSeason(result)).toBeNull();
    expect(result.current.calendarSaveError).toBe(CALENDAR_SAVE_FAILED_MESSAGE);
    expect(patches()).toHaveLength(0);
    console.error.mockRestore();
  });
});
