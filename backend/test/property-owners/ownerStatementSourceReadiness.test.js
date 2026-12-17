const {
  assessOwnerStatementSourceReadiness,
} = require("../../functions/property-owners/business/service/ownerStatementSourceReadiness.js");

const booking = (overrides = {}) => ({
  bookingId: "booking-1",
  currency: "EUR",
  rawTotalPriceMinor: "12500",
  rawRefundRequestedAmount: null,
  rawRefundedAmount: null,
  stripeRefundId: null,
  refundStatus: null,
  ...overrides,
});

const assessBooking = (overrides) =>
  assessOwnerStatementSourceReadiness({
    bookingCandidates: [booking(overrides)],
    invoiceSnapshots: [],
  }).bookings[0];

describe("assessOwnerStatementSourceReadiness refund review", () => {
  test.each([
    ["whitespace-only amount", { rawRefundRequestedAmount: "   " }],
    ["malformed amount", { rawRefundRequestedAmount: "12,50" }],
    ["non-decimal value type", { rawRefundedAmount: false }],
    ["non-zero decimal too small for Number", { rawRefundedAmount: "1e-999" }],
  ])("flags %s for reconciliation", (_label, overrides) => {
    expect(assessBooking(overrides).refundReviewRequired).toBe(true);
  });

  test.each(["0", "0.00", "-0.000", "0e+999"])("does not flag a zero decimal amount: %s", (amount) => {
    expect(assessBooking({ rawRefundRequestedAmount: amount }).refundReviewRequired).toBe(false);
  });

  test("does not flag a numeric zero amount", () => {
    expect(assessBooking({ rawRefundRequestedAmount: 0, rawRefundedAmount: 0n }).refundReviewRequired).toBe(false);
  });

  test("flags known refund identifiers and statuses", () => {
    expect(assessBooking({ stripeRefundId: "re_123" }).refundReviewRequired).toBe(true);
    expect(assessBooking({ refundStatus: "pending" }).refundReviewRequired).toBe(true);
  });

  test("keeps source readiness separate from calculation approval", () => {
    const result = assessOwnerStatementSourceReadiness({
      bookingCandidates: [booking({ rawRefundRequestedAmount: "   " })],
      invoiceSnapshots: [],
    });

    expect(result.calculationEnabled).toBe(false);
    expect(result.bookings[0].amountAndCurrencyStatus).toBe("complete");
    expect(result.bookings[0].refundReviewRequired).toBe(true);
  });
});
