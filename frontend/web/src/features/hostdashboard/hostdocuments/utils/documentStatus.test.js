import { displayStatusOf } from "./documentStatus";
import { DAY_MS } from "../../hostowners/utils/utcDate";

const TODAY = Date.UTC(2026, 11, 3);
const NOON_TODAY = TODAY + DAY_MS / 2;
const LAST_MINUTE_TODAY = TODAY + DAY_MS - 60000;
const dayOffset = (days) => TODAY + days * DAY_MS;

describe("displayStatusOf", () => {
  test.each([
    ["yesterday", "expired", dayOffset(-1)],
    ["the last millisecond of yesterday", "expired", TODAY - 1],
    ["a year ago", "expired", dayOffset(-365)],
    ["today", "expiringSoon", TODAY],
    ["later today", "expiringSoon", LAST_MINUTE_TODAY],
    ["tomorrow", "expiringSoon", dayOffset(1)],
    ["today + 30 days", "expiringSoon", dayOffset(30)],
    ["the last minute of today + 30 days", "expiringSoon", dayOffset(31) - 60000],
    ["today + 31 days", "active", dayOffset(31)],
    ["a year ahead", "active", dayOffset(365)],
  ])("an expiration date of %s is %s", (_label, status, expirationDate) => {
    expect(displayStatusOf(expirationDate, NOON_TODAY)).toBe(status);
  });

  test.each([
    ["null", null],
    ["undefined", undefined],
    ["a date string", "2026-12-01"],
    ["a negative number", -1],
    ["not a whole number", TODAY + 0.5],
  ])("a document whose expiration date is %s is active", (_label, expirationDate) => {
    expect(displayStatusOf(expirationDate, NOON_TODAY)).toBe("active");
  });

  test("counts in UTC days, whatever the time of day of now", () => {
    expect(displayStatusOf(dayOffset(30), TODAY)).toBe("expiringSoon");
    expect(displayStatusOf(dayOffset(30), LAST_MINUTE_TODAY)).toBe("expiringSoon");
    expect(displayStatusOf(dayOffset(-1), TODAY)).toBe("expired");
    expect(displayStatusOf(TODAY, LAST_MINUTE_TODAY)).toBe("expiringSoon");
  });

  test("moves a document to expired on the next UTC day", () => {
    expect(displayStatusOf(TODAY, dayOffset(1))).toBe("expired");
  });
});
