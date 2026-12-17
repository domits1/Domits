import { addDaysUTC, formatWeekRange, getMonthMatrix, getWeekRow, resolveWeekFocus, toKey } from "./date";

const utc = (year, month, day) => new Date(Date.UTC(year, month - 1, day));

describe("week helpers of the host calendar", () => {
  test("a week is the Monday to Sunday row that holds the day", () => {
    const week = getWeekRow(getMonthMatrix(utc(2026, 12, 16)), utc(2026, 12, 16));

    expect(week.map(toKey)).toEqual([
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
      "2026-12-20",
    ]);
  });

  test("a week at the start of a month holds the last days of the month before", () => {
    const week = getWeekRow(getMonthMatrix(utc(2026, 12, 1)), utc(2026, 12, 1));

    expect(week.map(toKey)).toEqual([
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ]);
  });

  test("moving a week forward over the end of the month lands in the next month's week", () => {
    const next = addDaysUTC(utc(2026, 12, 28), 7);

    expect(toKey(next)).toBe("2027-01-04");
    expect(getWeekRow(getMonthMatrix(next), next).map(toKey)[0]).toBe("2027-01-04");
  });

  test("names the week by its first and last day", () => {
    expect(formatWeekRange(getWeekRow(getMonthMatrix(utc(2026, 12, 16)), utc(2026, 12, 16)))).toBe(
      "Dec 14 - Dec 20, 2026"
    );
    expect(formatWeekRange(getWeekRow(getMonthMatrix(utc(2026, 12, 30)), utc(2026, 12, 30)))).toBe(
      "Dec 28, 2026 - Jan 3, 2027"
    );
    expect(formatWeekRange([])).toBe("");
  });

  test("opens on today's week when the calendar shows this month", () => {
    const now = new Date(Date.UTC(2026, 11, 16, 15, 30));

    expect(toKey(resolveWeekFocus(utc(2026, 12, 1), now))).toBe("2026-12-16");
  });

  test("opens on the first week of another month", () => {
    const now = new Date(Date.UTC(2026, 11, 16, 15, 30));

    expect(toKey(resolveWeekFocus(utc(2027, 3, 1), now))).toBe("2027-03-01");
  });
});
