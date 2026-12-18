import { MAX_WEEKDAY_RANGE_DAYS, getWeekdayDateKeys } from "./date";

describe("getWeekdayDateKeys", () => {
  test("lists every Monday between two dates, both included", () => {
    expect(getWeekdayDateKeys({ weekdays: [0], fromKey: "2026-12-14", untilKey: "2027-01-04" })).toEqual([
      "2026-12-14",
      "2026-12-21",
      "2026-12-28",
      "2027-01-04",
    ]);
  });

  test("lists more than one weekday in date order", () => {
    expect(getWeekdayDateKeys({ weekdays: [6, 0], fromKey: "2026-12-14", untilKey: "2026-12-21" })).toEqual([
      "2026-12-14",
      "2026-12-20",
      "2026-12-21",
    ]);
  });

  test("counts Sunday as 6 and Saturday as 5", () => {
    expect(getWeekdayDateKeys({ weekdays: [5, 6], fromKey: "2026-12-14", untilKey: "2026-12-20" })).toEqual([
      "2026-12-19",
      "2026-12-20",
    ]);
  });

  test("lists nothing without a weekday", () => {
    expect(getWeekdayDateKeys({ weekdays: [], fromKey: "2026-12-14", untilKey: "2026-12-28" })).toEqual([]);
    expect(getWeekdayDateKeys({ fromKey: "2026-12-14", untilKey: "2026-12-28" })).toEqual([]);
  });

  test("lists nothing when the end is before the start", () => {
    expect(getWeekdayDateKeys({ weekdays: [0], fromKey: "2026-12-28", untilKey: "2026-12-14" })).toEqual([]);
  });

  test("lists nothing for a date that is not a real day", () => {
    expect(getWeekdayDateKeys({ weekdays: [0], fromKey: "2026-02-30", untilKey: "2026-12-14" })).toEqual([]);
    expect(getWeekdayDateKeys({ weekdays: [0], fromKey: "tomorrow", untilKey: "2026-12-14" })).toEqual([]);
  });

  test("keeps to one year at most", () => {
    const keys = getWeekdayDateKeys({ weekdays: [0, 1, 2, 3, 4, 5, 6], fromKey: "2026-01-01", untilKey: "2030-01-01" });

    expect(keys).toHaveLength(MAX_WEEKDAY_RANGE_DAYS);
    expect(keys[0]).toBe("2026-01-01");
  });
});
