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
const mondays = { weekdays: [0], fromKey: "2026-12-14", untilKey: "2026-12-28" };

const setup = async (props = {}) => {
  const { result } = renderHook(() => useCalendarSelection({ ...baseProps, ...props }));
  await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1));
  return result;
};

const savedDates = () => {
  const call = global.fetch.mock.calls.find(([, options]) => options?.method === "PATCH");
  return call ? JSON.parse(call[1].body).overrides : [];
};

describe("useCalendarSelection blocking a weekday", () => {
  beforeEach(() => {
    getAccessToken.mockReturnValue("token");
    global.fetch = jest.fn(async (_url, options) =>
      okResponse({ overrides: options?.method === "PATCH" ? JSON.parse(options.body).overrides : [] })
    );
  });

  it("blocks every chosen weekday and saves them in one request", async () => {
    const result = await setup();

    let blocked;
    await act(async () => {
      blocked = await result.current.handleBlockWeekdays(mondays);
    });

    expect(blocked).toBe(3);
    expect(savedDates().map((override) => override.date)).toEqual([20261214, 20261221, 20261228]);
    expect(savedDates().every((override) => override.isAvailable === false)).toBe(true);
    ["2026-12-14", "2026-12-21", "2026-12-28"].forEach((key) =>
      expect(result.current.availabilityOverrides[key]).toBe(false)
    );
    expect(global.fetch.mock.calls.filter(([, options]) => options?.method === "PATCH")).toHaveLength(1);
  });

  it("leaves a booked day as it is", async () => {
    const result = await setup({ bookedDateKeysByPropertyId: { "property-1": ["2026-12-21"] } });

    let blocked;
    await act(async () => {
      blocked = await result.current.handleBlockWeekdays(mondays);
    });

    expect(blocked).toBe(2);
    expect(savedDates().map((override) => override.date)).toEqual([20261214, 20261228]);
  });

  it("leaves a day blocked by another calendar as it is", async () => {
    const result = await setup({ externalBlockedDates: new Set(["2026-12-14"]) });

    let blocked;
    await act(async () => {
      blocked = await result.current.handleBlockWeekdays(mondays);
    });

    expect(blocked).toBe(2);
    expect(savedDates().map((override) => override.date)).toEqual([20261221, 20261228]);
  });

  it("saves nothing when no day is left to block", async () => {
    const result = await setup({ bookedDateKeysByPropertyId: { "property-1": ["2026-12-14", "2026-12-21", "2026-12-28"] } });

    let blocked;
    await act(async () => {
      blocked = await result.current.handleBlockWeekdays(mondays);
    });

    expect(blocked).toBe(0);
    expect(global.fetch.mock.calls.filter(([, options]) => options?.method === "PATCH")).toHaveLength(0);
  });

  it("reports that the save failed instead of how many days it blocked", async () => {
    global.fetch = jest.fn(async (_url, options) =>
      options?.method === "PATCH" ? { ok: false, status: 500, json: async () => ({}) } : okResponse({ overrides: [] })
    );
    jest.spyOn(console, "error").mockImplementation(() => {});
    const result = await setup();

    let blocked;
    await act(async () => {
      blocked = await result.current.handleBlockWeekdays(mondays);
    });

    expect(blocked).toBeNull();
    await waitFor(() => expect(result.current.calendarSaveError).toBe(CALENDAR_SAVE_FAILED_MESSAGE));
    console.error.mockRestore();
  });

  it("reports that nothing was saved when there is no session any more", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    const result = await setup();
    getAccessToken.mockReturnValue(null);

    let blocked;
    await act(async () => {
      blocked = await result.current.handleBlockWeekdays(mondays);
    });

    expect(blocked).toBeNull();
    expect(result.current.calendarSaveError).toBe(CALENDAR_SAVE_FAILED_MESSAGE);
    expect(global.fetch.mock.calls.filter(([, options]) => options?.method === "PATCH")).toHaveLength(0);
    console.error.mockRestore();
  });
});
