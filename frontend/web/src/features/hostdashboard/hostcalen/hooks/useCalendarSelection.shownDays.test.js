import { act, renderHook, waitFor } from "@testing-library/react";
import { getAccessToken } from "../../../../services/getAccessToken";
import { useCalendarSelection } from "./useCalendarSelection";

jest.mock("../../../../services/getAccessToken", () => ({ getAccessToken: jest.fn() }));

const utc = (year, month, day) => new Date(Date.UTC(year, month - 1, day));
const weekOf = (firstDay) => [[0, 1, 2, 3, 4, 5, 6].map((offset) => utc(2026, 12, firstDay + offset))];

const hookProps = {
  cursor: utc(2026, 12, 14),
  monthGrid: weekOf(14),
  selectWholeGrid: true,
  selectedPropertyId: "property-1",
  pricingSnapshot: { nightlyRate: 100, weekendRate: 120 },
  availabilityRanges: [],
  externalBlockedDates: new Set(),
  bookedDateKeysByPropertyId: {},
};

describe("useCalendarSelection when the shown days change", () => {
  beforeEach(() => {
    getAccessToken.mockReturnValue("token");
    global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ overrides: [] }) }));
  });

  const selectDay = async (result, key) => {
    await waitFor(() => expect(global.fetch).toHaveBeenCalled());
    act(() => result.current.handleDateSelect({ key }));
    act(() => result.current.handleDateSelect({ key }));
    expect(result.current.selectedDateKeys).toEqual([key]);
  };

  it("clears a selection that is no longer shown", async () => {
    const { result, rerender } = renderHook((props) => useCalendarSelection(props), { initialProps: hookProps });
    await selectDay(result, "2026-12-16");

    rerender({ ...hookProps, cursor: utc(2026, 12, 21), monthGrid: weekOf(21) });

    expect(result.current.selectedDateKeys).toEqual([]);
    expect(result.current.pendingSelectionStartKey).toBeNull();
  });

  it("keeps a selection that is still shown", async () => {
    const { result, rerender } = renderHook((props) => useCalendarSelection(props), { initialProps: hookProps });
    await selectDay(result, "2026-12-16");

    rerender({ ...hookProps, monthGrid: weekOf(14) });

    expect(result.current.selectedDateKeys).toEqual(["2026-12-16"]);
  });

  it("resets the price the host typed together with the selection", async () => {
    const { result, rerender } = renderHook((props) => useCalendarSelection(props), { initialProps: hookProps });
    await selectDay(result, "2026-12-16");
    act(() => result.current.handleSelectionPriceChange("150"));
    expect(result.current.selectionPriceInput).toBe("150");
    expect(result.current.selectionPriceDirty).toBe(true);

    rerender({ ...hookProps, cursor: utc(2026, 12, 21), monthGrid: weekOf(21) });

    expect(result.current.selectionPriceInput).toBe("");
    expect(result.current.selectionPriceDirty).toBe(false);
  });
});
