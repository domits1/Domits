const { buildOwnerStatementLines } = require("../../functions/property-owners/business/service/ownerStatementDraftBuilder.js");

const OWNER_ID = "owner-1";
const DAY = 86400000;
const ARRIVAL = Date.UTC(2026, 0, 1);
const PERIOD = { periodStartMs: ARRIVAL, periodEndMs: ARRIVAL + 2 * DAY };

const makeBooking = (overrides = {}) => ({
  bookingId: "booking-1",
  propertyId: "property-1",
  status: "Paid",
  arrivalDateMs: ARRIVAL,
  departureDateMs: ARRIVAL + 2 * DAY,
  checkedOutAtMs: ARRIVAL + 2 * DAY,
  cancelledAtMs: null,
  rawRefundRequestedAmount: null,
  rawRefundedAmount: null,
  stripeRefundId: null,
  refundStatus: null,
  ...overrides,
});

const makeInvoice = (overrides = {}) => ({
  invoiceId: "invoice-1",
  bookingId: "booking-1",
  propertyId: "property-1",
  arrivalDateMs: ARRIVAL,
  departureDateMs: ARRIVAL + 2 * DAY,
  currency: "EUR",
  ratePerNightMinor: "10000",
  grossAmountMinor: "20000",
  nights: 2,
  status: "finalized",
  ...overrides,
});

const assignments = [{
  owner_id: OWNER_ID,
  property_id: "property-1",
  ownership_basis_points: 10000,
  effective_from: ARRIVAL,
  effective_to: null,
}];

const build = (overrides = {}) => buildOwnerStatementLines({
  ownerId: OWNER_ID,
  ...PERIOD,
  currency: "EUR",
  bookingCandidates: [makeBooking()],
  invoiceSnapshots: [makeInvoice()],
  ownershipAssignments: assignments,
  ...overrides,
});

describe("buildOwnerStatementLines", () => {
  test("splits finalized invoice gross into exact minor-unit stay-night lines", () => {
    const result = build();

    expect(result.lines.map((line) => line.amountMinorUnits)).toEqual(["10000", "10000"]);
    expect(result.lines.every((line) => line.kind === "income")).toBe(true);
    expect(result.includedBookingIds).toEqual(["booking-1"]);
  });

  test("applies the effective ownership shares for each stay night", () => {
    const result = build({
      ownershipAssignments: [
        {
          owner_id: OWNER_ID,
          property_id: "property-1",
          ownership_basis_points: 10000,
          effective_from: ARRIVAL,
          effective_to: ARRIVAL + DAY,
        },
        {
          owner_id: OWNER_ID,
          property_id: "property-1",
          ownership_basis_points: 5000,
          effective_from: ARRIVAL + DAY,
          effective_to: null,
        },
        {
          owner_id: "owner-2",
          property_id: "property-1",
          ownership_basis_points: 5000,
          effective_from: ARRIVAL + DAY,
          effective_to: null,
        },
      ],
    });

    expect(result.lines.map((line) => line.ownershipShares.find((share) => share.ownerId === OWNER_ID).ownershipBasisPoints))
      .toEqual([10000, 5000]);
  });

  test("includes only a succeeded Stripe refund with a refund id", () => {
    const result = build({
      bookingCandidates: [makeBooking({
        rawRefundRequestedAmount: "5000",
        rawRefundedAmount: "5000",
        stripeRefundId: "re_123",
        refundStatus: "refunded",
      })],
    });

    const refunds = result.lines.filter((line) => line.kind === "deduction");
    expect(refunds.map((line) => line.amountMinorUnits)).toEqual(["2500", "2500"]);
    expect(refunds.every((line) => line.sourceId === "re_123")).toBe(true);
  });

  test("excludes requested or pending refunds and records a warning", () => {
    const result = build({
      bookingCandidates: [makeBooking({
        rawRefundRequestedAmount: "5000",
        rawRefundedAmount: "5000",
        stripeRefundId: null,
        refundStatus: "unknown",
      })],
    });

    expect(result.lines.some((line) => line.kind === "deduction")).toBe(false);
    expect(result.warnings.some((warning) => warning.code === "refund_not_confirmed_excluded")).toBe(true);
  });

  test("does not warn when the database returns zero-valued refund amounts as strings", () => {
    const result = build({
      bookingCandidates: [makeBooking({
        rawRefundRequestedAmount: "0",
        rawRefundedAmount: "0",
        stripeRefundId: null,
        refundStatus: null,
      })],
    });

    expect(result.lines.some((line) => line.kind === "deduction")).toBe(false);
    expect(result.warnings.some((warning) => warning.code === "refund_not_confirmed_excluded")).toBe(false);
  });

  test("skips a stay with no owner-share nights before requiring an invoice", () => {
    const result = build({
      bookingCandidates: [makeBooking()],
      invoiceSnapshots: [],
      ownershipAssignments: [],
    });

    expect(result.lines).toEqual([]);
    expect(result.includedBookingIds).toEqual([]);
  });

  test("includes only the stay nights after the owner gains a share", () => {
    const result = build({
      bookingCandidates: [makeBooking()],
      invoiceSnapshots: [makeInvoice()],
      ownershipAssignments: [{
        owner_id: OWNER_ID,
        property_id: "property-1",
        ownership_basis_points: 10000,
        effective_from: ARRIVAL + DAY,
        effective_to: null,
      }],
    });

    expect(result.lines.map((line) => line.amountMinorUnits)).toEqual(["10000"]);
    expect(result.includedBookingIds).toEqual(["booking-1"]);
  });

  test("blocks an ownership allocation that does not total 10000 basis points", () => {
    expect(() => build({
      ownershipAssignments: [{
        owner_id: OWNER_ID,
        property_id: "property-1",
        ownership_basis_points: 9000,
        effective_from: ARRIVAL,
        effective_to: null,
      }],
    })).toThrow("must total exactly 10000 basis points");
  });

  test("splits invoice gross across stay nights without using the displayed nightly rate", () => {
    const result = build({
      invoiceSnapshots: [makeInvoice({ grossAmountMinor: "20001", ratePerNightMinor: "9999" })],
    });
    expect(result.lines.map((line) => line.amountMinorUnits)).toEqual(["10001", "10000"]);
  });

  test("blocks an invoice for a different property", () => {
    expect(() => build({
      invoiceSnapshots: [makeInvoice({ propertyId: "property-2" })],
    })).toThrow("invoice_property_mismatch");
  });

  test("blocks invoice dates that do not match the booking stay", () => {
    expect(() => build({
      invoiceSnapshots: [makeInvoice({ departureDateMs: ARRIVAL + DAY })],
    })).toThrow("invoice_stay_dates_mismatch");
  });

  test("blocks a confirmed refund larger than invoice gross", () => {
    expect(() => build({
      bookingCandidates: [makeBooking({
        rawRefundedAmount: "20001",
        stripeRefundId: "re_123",
        refundStatus: "refunded",
      })],
    })).toThrow("refund_exceeds_invoice_gross");
  });
});
