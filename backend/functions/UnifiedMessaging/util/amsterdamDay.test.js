import { previousDayInAmsterdam } from "./amsterdamDay.js";

const at = (iso) => new Date(iso).getTime();
const HOUR = 60 * 60 * 1000;

describe("previousDayInAmsterdam", () => {
  test("gives yesterday from midnight to midnight in Amsterdam in winter", () => {
    expect(previousDayInAmsterdam(at("2026-12-09T07:00:00Z"))).toEqual({
      since: at("2026-12-07T23:00:00Z"),
      until: at("2026-12-08T23:00:00Z"),
    });
  });

  test("gives yesterday from midnight to midnight in Amsterdam in summer", () => {
    expect(previousDayInAmsterdam(at("2026-07-15T06:00:00Z"))).toEqual({
      since: at("2026-07-13T22:00:00Z"),
      until: at("2026-07-14T22:00:00Z"),
    });
  });

  test("covers all 25 hours of the day the clocks go back", () => {
    const { since, until } = previousDayInAmsterdam(at("2026-10-26T07:00:00Z"));

    expect(since).toBe(at("2026-10-24T22:00:00Z"));
    expect(until - since).toBe(25 * HOUR);
  });

  test("covers the 23 hours of the day the clocks go forward", () => {
    const { since, until } = previousDayInAmsterdam(at("2027-03-29T06:00:00Z"));

    expect(since).toBe(at("2027-03-27T23:00:00Z"));
    expect(until - since).toBe(23 * HOUR);
  });

  test("two mornings in a row leave no gap and no overlap", () => {
    const monday = previousDayInAmsterdam(at("2026-10-26T07:00:00Z"));
    const tuesday = previousDayInAmsterdam(at("2026-10-27T07:00:00Z"));

    expect(tuesday.since).toBe(monday.until);
  });

  test("a late run still gives yesterday", () => {
    expect(previousDayInAmsterdam(at("2026-12-09T22:30:00Z"))).toEqual({
      since: at("2026-12-07T23:00:00Z"),
      until: at("2026-12-08T23:00:00Z"),
    });
  });
});
