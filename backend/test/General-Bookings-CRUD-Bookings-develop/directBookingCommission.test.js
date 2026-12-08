import { calculateDirectBookingCommission } from "../../functions/General-Bookings-CRUD-Bookings-develop/util/directBookingCommission.js";

describe("Direct Booking annual commission tiers", () => {
  test.each([
    [0, 24_999_999, 490],
    [0, 25_000_000, 450],
    [0, 100_000_000, 390],
    [10_000_000, 14_999_999, 490],
    [10_000_000, 15_000_000, 450],
  ])("selects the tier for annual revenue before %i plus booking amount %i", (before, booking, expectedBasisPoints) => {
    expect(calculateDirectBookingCommission({
      annualRevenueBeforeBookingCents: before,
      commissionableAccommodationCents: booking,
    })).toMatchObject({
      rateBasisPoints: expectedBasisPoints,
      rate: expectedBasisPoints / 10_000,
      annualRevenueCents: before + booking,
    });
  });

  test.each([
    [90, 4],
    [500, 25],
    [10_200, 500],
  ])("rounds %i accommodation cents to %i commission cents", (accommodationCents, expectedCents) => {
    expect(calculateDirectBookingCommission({
      annualRevenueBeforeBookingCents: 0,
      commissionableAccommodationCents: accommodationCents,
    })).toMatchObject({
      rateBasisPoints: 490,
      commissionAmountCents: expectedCents,
    });
  });

  test("accepts digit strings from BIGINT values", () => {
    expect(calculateDirectBookingCommission({
      annualRevenueBeforeBookingCents: "0",
      commissionableAccommodationCents: "10200",
    }).commissionAmountCents).toBe(500);
  });

  test("uses inclusive tier ceilings at every cent boundary", () => {
    expect(calculateDirectBookingCommission({
      annualRevenueBeforeBookingCents: 24_999_998,
      commissionableAccommodationCents: 1,
    }).rateBasisPoints).toBe(490);
    expect(calculateDirectBookingCommission({
      annualRevenueBeforeBookingCents: 24_999_999,
      commissionableAccommodationCents: 1,
    }).rateBasisPoints).toBe(450);
    expect(calculateDirectBookingCommission({
      annualRevenueBeforeBookingCents: 99_999_998,
      commissionableAccommodationCents: 1,
    }).rateBasisPoints).toBe(450);
    expect(calculateDirectBookingCommission({
      annualRevenueBeforeBookingCents: 99_999_999,
      commissionableAccommodationCents: 1,
    }).rateBasisPoints).toBe(390);
  });

  test("keeps the third tier inclusive through €4,999,999.99", () => {
    expect(calculateDirectBookingCommission({
      annualRevenueBeforeBookingCents: 0,
      commissionableAccommodationCents: 499_999_999,
    }).rateBasisPoints).toBe(390);
  });

  test("requires a configured Enterprise rate at five million euros", () => {
    expect(() => calculateDirectBookingCommission({
      annualRevenueBeforeBookingCents: 499_999_999,
      commissionableAccommodationCents: 1,
    })).toThrow(expect.objectContaining({
      code: "DIRECT_BOOKING_ENTERPRISE_RATE_REQUIRED",
      statusCode: 409,
    }));
  });

  test.each([
    [-1, 100],
    [0.5, 100],
    [Number.MAX_SAFE_INTEGER, 1],
    [null, 100],
    ["", 100],
    [" ", 100],
    [true, 100],
    ["1.5", 100],
  ])("rejects invalid annual revenue values %p", (before, booking) => {
    expect(() => calculateDirectBookingCommission({
      annualRevenueBeforeBookingCents: before,
      commissionableAccommodationCents: booking,
    })).toThrow();
  });

  test("rejects a zero accommodation amount", () => {
    expect(() => calculateDirectBookingCommission({
      annualRevenueBeforeBookingCents: 0,
      commissionableAccommodationCents: 0,
    })).toThrow("A direct booking must have a positive commissionable accommodation amount.");
  });
});
