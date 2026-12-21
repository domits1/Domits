import { getMonthlyOccupancy } from "./occupancy";

const utc = (year, month, day) => new Date(Date.UTC(year, month - 1, day));

describe("getMonthlyOccupancy", () => {
  test("counts the booked nights of each month, starting with the month of the date", () => {
    const result = getMonthlyOccupancy({
      bookedDateKeys: ["2026-12-02", "2026-12-03", "2027-01-15"],
      fromDate: utc(2026, 12, 16),
      months: 3,
    });

    expect(result.map(({ label, bookedNights, totalNights }) => [label, bookedNights, totalNights])).toEqual([
      ["Dec 2026", 2, 31],
      ["Jan 2027", 1, 31],
      ["Feb 2027", 0, 28],
    ]);
  });

  test("rounds the share of booked nights to a whole percent", () => {
    const keys = Array.from({ length: 10 }, (_, index) => `2026-12-${`${index + 1}`.padStart(2, "0")}`);

    const [december] = getMonthlyOccupancy({ bookedDateKeys: keys, fromDate: utc(2026, 12, 1), months: 1 });

    expect(december.percent).toBe(32);
  });

  test("shows 100 percent for a month that is booked every night", () => {
    const keys = Array.from({ length: 28 }, (_, index) => `2027-02-${`${index + 1}`.padStart(2, "0")}`);

    const [february] = getMonthlyOccupancy({ bookedDateKeys: keys, fromDate: utc(2027, 2, 10), months: 1 });

    expect(february).toMatchObject({ bookedNights: 28, totalNights: 28, percent: 100 });
  });

  test("counts a night once even when it is listed twice", () => {
    const [december] = getMonthlyOccupancy({
      bookedDateKeys: ["2026-12-02", "2026-12-02"],
      fromDate: utc(2026, 12, 1),
      months: 1,
    });

    expect(december.bookedNights).toBe(1);
  });

  test("gives every month zero when there are no bookings", () => {
    const result = getMonthlyOccupancy({ bookedDateKeys: undefined, fromDate: utc(2026, 12, 1) });

    expect(result).toHaveLength(6);
    expect(result.every((month) => month.bookedNights === 0 && month.percent === 0)).toBe(true);
  });

  test("runs over the year end", () => {
    const result = getMonthlyOccupancy({ bookedDateKeys: [], fromDate: utc(2026, 11, 20), months: 3 });

    expect(result.map((month) => month.key)).toEqual(["2026-11", "2026-12", "2027-01"]);
  });
});
