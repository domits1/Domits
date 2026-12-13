import {
  calculateDirectBookingCommission,
  directBookingRateFor,
} from "./directBookingRatePlan";

describe("direct booking rate plan", () => {
  test("uses 4.9% for Essentials and 4.5% for Elite", () => {
    expect(directBookingRateFor("essentials")).toBe(0.049);
    expect(directBookingRateFor("elite")).toBe(0.045);
  });

  test("uses the Essentials rate for any other plan value", () => {
    expect(directBookingRateFor(undefined)).toBe(0.049);
    expect(directBookingRateFor("enterprise")).toBe(0.049);
  });

  test("calculates the host fee in cents per plan", () => {
    expect(calculateDirectBookingCommission(50_000, "essentials")).toBe(2_450);
    expect(calculateDirectBookingCommission(50_000, "elite")).toBe(2_250);
  });

  test("rounds an exact half cent up like the booking backend", () => {
    expect(calculateDirectBookingCommission(100, "elite")).toBe(5);
    expect(calculateDirectBookingCommission(300, "elite")).toBe(14);
    expect(calculateDirectBookingCommission(110, "essentials")).toBe(5);
  });

  test("returns zero for an amount that is not a positive number", () => {
    expect(calculateDirectBookingCommission(-100, "elite")).toBe(0);
    expect(calculateDirectBookingCommission("abc", "elite")).toBe(0);
  });
});
