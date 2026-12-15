import { toInternationalDigits } from "./phoneDigits.js";

describe("toInternationalDigits", () => {
  test.each([
    ["+31 6 1234 5678", "31612345678"],
    ["+31612345678", "31612345678"],
    ["0031 6-12.34.56.78", "31612345678"],
    ["  +44 (20) 7946 0958 ", "442079460958"],
  ])("reads %p as %p", (input, expected) => {
    expect(toInternationalDigits(input)).toBe(expected);
  });

  test.each([
    ["a local number without a country code", "06 1234 5678"],
    ["too few digits", "+31 612"],
    ["more than 15 digits", "+3161234567890123"],
    ["a country code starting with 0", "+0612345678"],
    ["letters", "+31 6 CALL ME"],
    ["an empty string", "   "],
    ["no value", null],
    ["a number type", 31612345678],
  ])("returns null for %s", (_label, input) => {
    expect(toInternationalDigits(input)).toBeNull();
  });
});
