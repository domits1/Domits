import { getCalendarConflicts } from "./conflicts";

const TODAY = "2026-12-17";

describe("getCalendarConflicts", () => {
  test("finds the nights that are booked and blocked by another calendar", () => {
    const result = getCalendarConflicts({
      bookedDateKeys: ["2026-12-20", "2026-12-21", "2026-12-25"],
      externalBlockedDates: new Set(["2026-12-21", "2026-12-25", "2026-12-30"]),
      todayKey: TODAY,
    });

    expect(result).toEqual([
      { fromKey: "2026-12-21", toKey: "2026-12-21", nights: 1 },
      { fromKey: "2026-12-25", toKey: "2026-12-25", nights: 1 },
    ]);
  });

  test("groups consecutive nights into one run", () => {
    const result = getCalendarConflicts({
      bookedDateKeys: ["2026-12-24", "2026-12-25", "2026-12-26"],
      externalBlockedDates: new Set(["2026-12-24", "2026-12-25", "2026-12-26"]),
      todayKey: TODAY,
    });

    expect(result).toEqual([{ fromKey: "2026-12-24", toKey: "2026-12-26", nights: 3 }]);
  });

  test("keeps a run together over the year end and over a month end", () => {
    const keys = ["2026-12-31", "2027-01-01"];

    const result = getCalendarConflicts({ bookedDateKeys: keys, externalBlockedDates: new Set(keys), todayKey: TODAY });

    expect(result).toEqual([{ fromKey: "2026-12-31", toKey: "2027-01-01", nights: 2 }]);
  });

  test("ignores nights in the past", () => {
    const result = getCalendarConflicts({
      bookedDateKeys: ["2026-12-10", "2026-12-17"],
      externalBlockedDates: new Set(["2026-12-10", "2026-12-17"]),
      todayKey: TODAY,
    });

    expect(result).toEqual([{ fromKey: "2026-12-17", toKey: "2026-12-17", nights: 1 }]);
  });

  test("sorts the runs and counts a night once", () => {
    const result = getCalendarConflicts({
      bookedDateKeys: ["2027-01-05", "2026-12-20", "2026-12-20"],
      externalBlockedDates: ["2026-12-20", "2027-01-05"],
      todayKey: TODAY,
    });

    expect(result.map((range) => range.fromKey)).toEqual(["2026-12-20", "2027-01-05"]);
  });

  test("finds nothing without bookings or without blocked dates", () => {
    expect(getCalendarConflicts({ bookedDateKeys: undefined, externalBlockedDates: new Set(["2026-12-20"]), todayKey: TODAY })).toEqual([]);
    expect(getCalendarConflicts({ bookedDateKeys: ["2026-12-20"], externalBlockedDates: undefined, todayKey: TODAY })).toEqual([]);
  });

  test("does not count the day a guest leaves as a conflict when another block starts that day", () => {
    const result = getCalendarConflicts({
      bookedDateKeys: ["2026-12-20", "2026-12-21"],
      externalBlockedDates: new Set(["2026-12-22", "2026-12-23"]),
      todayKey: TODAY,
    });

    expect(result).toEqual([]);
  });

  test("does not count the day another block ends as a conflict when a guest arrives that day", () => {
    const result = getCalendarConflicts({
      bookedDateKeys: ["2026-12-22", "2026-12-23"],
      externalBlockedDates: new Set(["2026-12-20", "2026-12-21"]),
      todayKey: TODAY,
    });

    expect(result).toEqual([]);
  });
});
