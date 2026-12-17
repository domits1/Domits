import { act, renderHook, waitFor } from "@testing-library/react";
import { getAccessToken } from "../../../../services/getAccessToken";
import { useCalendarSelection } from "./useCalendarSelection";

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
    global.fetch = jest.fn(async () => okResponse({ overrides: [] }));
  });

  it("blocks every chosen weekday and saves them in one request", async () => {
    const result = await setup();

    let blocked;
    act(() => {
      blocked = result.current.handleBlockWeekdays(mondays);
    });

    expect(blocked).toBe(3);
    ["2026-12-14", "2026-12-21", "2026-12-28"].forEach((key) =>
      expect(result.current.availabilityOverrides[key]).toBe(false)
    );
    await waitFor(() => expect(savedDates()).toHaveLength(3));
    expect(global.fetch.mock.calls.filter(([, options]) => options?.method === "PATCH")).toHaveLength(1);
  });

  it("leaves a booked day as it is", async () => {
    const result = await setup({ bookedDateKeysByPropertyId: { "property-1": ["2026-12-21"] } });

    let blocked;
    act(() => {
      blocked = result.current.handleBlockWeekdays(mondays);
    });

    expect(blocked).toBe(2);
    expect(result.current.availabilityOverrides["2026-12-21"]).toBeUndefined();
    await waitFor(() => expect(savedDates()).toHaveLength(2));
  });

  it("leaves a day blocked by another calendar as it is", async () => {
    const result = await setup({ externalBlockedDates: new Set(["2026-12-14"]) });

    let blocked;
    act(() => {
      blocked = result.current.handleBlockWeekdays(mondays);
    });

    expect(blocked).toBe(2);
    expect(result.current.availabilityOverrides["2026-12-14"]).toBeUndefined();
  });

  it("saves nothing when no day is left to block", async () => {
    const result = await setup({ bookedDateKeysByPropertyId: { "property-1": ["2026-12-14", "2026-12-21", "2026-12-28"] } });

    let blocked;
    act(() => {
      blocked = result.current.handleBlockWeekdays(mondays);
    });

    expect(blocked).toBe(0);
    expect(global.fetch.mock.calls.filter(([, options]) => options?.method === "PATCH")).toHaveLength(0);
  });
});
