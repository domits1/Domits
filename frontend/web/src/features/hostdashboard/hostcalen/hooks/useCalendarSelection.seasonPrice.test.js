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
const season = { fromKey: "2026-12-24", untilKey: "2026-12-27", price: "150" };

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
    count = await result.current.handleSetSeasonPrice(input);
  });
  return count;
};

describe("useCalendarSelection setting a season price", () => {
  beforeEach(() => {
    getAccessToken.mockReturnValue("token");
    global.fetch = jest.fn(async (_url, options) =>
      okResponse({ overrides: options?.method === "PATCH" ? JSON.parse(options.body).overrides : [] })
    );
  });

  it("sets the price of every day of the season and saves them in one request", async () => {
    const result = await setup();

    const count = await runSeason(result);

    expect(count).toBe(4);
    expect(patches()).toHaveLength(1);
    expect(savedOverrides().map((override) => [override.date, override.nightlyPrice])).toEqual([
      [20261224, 150],
      [20261225, 150],
      [20261226, 150],
      [20261227, 150],
    ]);
  });

  it("runs over the end of a month", async () => {
    const result = await setup();

    const count = await runSeason(result, { fromKey: "2026-12-30", untilKey: "2027-01-02", price: 90 });

    expect(count).toBe(4);
    expect(savedOverrides().map((override) => override.date)).toEqual([20261230, 20261231, 20270101, 20270102]);
  });

  it("leaves booked days and days blocked by another calendar as they are", async () => {
    const result = await setup({
      bookedDateKeysByPropertyId: { "property-1": ["2026-12-24"] },
      externalBlockedDates: new Set(["2026-12-25"]),
    });

    const count = await runSeason(result);

    expect(count).toBe(2);
    expect(savedOverrides().map((override) => override.date)).toEqual([20261226, 20261227]);
  });

  it("saves nothing when no day is left", async () => {
    const result = await setup({ bookedDateKeysByPropertyId: { "property-1": ["2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"] } });

    expect(await runSeason(result)).toBe(0);
    expect(patches()).toHaveLength(0);
  });

  it("saves nothing for a price that is too low or not a number", async () => {
    const result = await setup();

    expect(await runSeason(result, { ...season, price: "1" })).toBe(0);
    expect(await runSeason(result, { ...season, price: "abc" })).toBe(0);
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
