jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const { Service } = require("../../functions/property-owners/business/service/service.js");
const { NotFoundException } = require("../../functions/property-owners/util/exception/notFoundException.js");

const OWNER_ID = "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";
const PERIOD_START = Date.UTC(2026, 10, 1);
const PERIOD_END = Date.UTC(2026, 11, 1);
const QUERY = {
  action: "financial-data",
  id: OWNER_ID,
  period_start_ms: String(PERIOD_START),
  period_end_ms: String(PERIOD_END),
  limit: "2",
  offset: "4",
};

const createService = ({
  owner = { id: OWNER_ID, host_id: "host-1", owner_type: "individual", status: "active", email: "private@example.com" },
  assignments = [],
  bookings = [],
  invoices = [],
  properties = [],
} = {}) => {
  const repository = {
    findOwnerByIdAndHost: jest.fn(async () => owner),
    findAssignmentsByOwnerAndHostForPeriod: jest.fn(async () => assignments),
    findPropertyTitlesByIds: jest.fn(async (propertyIds, hostId) =>
      properties.filter((property) => propertyIds.includes(property.id) && property.hostId === hostId)
    ),
    findBookingFinancialCandidates: jest.fn(async () => bookings),
    findInvoiceFinancialSnapshots: jest.fn(async () => invoices),
  };
  return { repository, service: new Service({ repository }) };
};

describe("Service.getFinancialSourceData", () => {
  test("uses EUR fallback for native direct and all inquiry bookings", async () => {
    const assignments = [{ owner_id: OWNER_ID, property_id: "property-1" }];
    const bookings = [
      {
        id: "direct-null-currency",
        property_id: "property-1",
        bookingtype: "direct",
        currency: null,
        total_price: 120,
        createdat: PERIOD_START,
      },
      {
        id: "direct-empty-currency",
        property_id: "property-1",
        bookingtype: "direct",
        currency: "",
        total_price: 150,
        createdat: PERIOD_START + 1,
      },
      {
        id: "standalone-site-missing-currency",
        property_id: "property-1",
        bookingtype: "inquiry",
        booking_source: "STANDALONE_SITE",
        currency: null,
        total_price: 175,
        createdat: PERIOD_START + 2,
      },
      {
        id: "native-inquiry-null-source-missing-currency",
        property_id: "property-1",
        bookingtype: "inquiry",
        booking_source: null,
        currency: null,
        total_price: 200,
        createdat: PERIOD_START + 3,
      },
      {
        id: "channex-priced-missing-currency",
        property_id: "property-1",
        bookingtype: "channex",
        currency: null,
        total_price: 250,
        createdat: PERIOD_START + 4,
      },
      {
        id: "channex-zero-priced-missing-currency",
        property_id: "property-1",
        bookingtype: "channex",
        currency: "",
        total_price: 0,
        createdat: PERIOD_START + 5,
      },
      {
        id: "channex-unpriced-missing-currency",
        property_id: "property-1",
        bookingtype: "channex",
        currency: null,
        total_price: null,
        createdat: PERIOD_START + 6,
      },
      {
        id: "siteminder-unpriced-missing-currency",
        property_id: "property-1",
        bookingtype: "siteminder",
        currency: null,
        total_price: null,
        createdat: PERIOD_START + 7,
      },
      {
        id: "siteminder-stored-lowercase-currency",
        property_id: "property-1",
        bookingtype: "siteminder",
        currency: "usd",
        total_price: 300,
        createdat: PERIOD_START + 8,
      },
    ];
    const { service } = createService({ assignments, bookings });

    const result = await service.getFinancialSourceData("host-1", { ...QUERY, limit: "9" });

    expect(result.bookingCandidates.map(({ bookingId, currency }) => ({ bookingId, currency }))).toEqual([
      { bookingId: "direct-null-currency", currency: "EUR" },
      { bookingId: "direct-empty-currency", currency: "EUR" },
      { bookingId: "standalone-site-missing-currency", currency: "EUR" },
      { bookingId: "native-inquiry-null-source-missing-currency", currency: "EUR" },
      { bookingId: "channex-priced-missing-currency", currency: null },
      { bookingId: "channex-zero-priced-missing-currency", currency: null },
      { bookingId: "channex-unpriced-missing-currency", currency: null },
      { bookingId: "siteminder-unpriced-missing-currency", currency: null },
      { bookingId: "siteminder-stored-lowercase-currency", currency: "USD" },
    ]);
    expect(result.dataQuality.missingCurrencyBookingIds).toEqual([
      "channex-priced-missing-currency",
      "channex-zero-priced-missing-currency",
      "channex-unpriced-missing-currency",
      "siteminder-unpriced-missing-currency",
    ]);
    expect(result.dataQuality.missingChannexCurrencyBookingIds).toEqual([
      "channex-priced-missing-currency",
      "channex-zero-priced-missing-currency",
      "channex-unpriced-missing-currency",
    ]);
  });

  test("returns historical ownership, raw booking fields and linked invoice snapshots without calculating totals", async () => {
    const assignments = [
      {
        owner_id: OWNER_ID,
        property_id: "property-1",
        ownership_basis_points: 6000,
        effective_from: PERIOD_START - 86400000,
        effective_to: PERIOD_START + 86400000,
      },
      {
        owner_id: OWNER_ID,
        property_id: "property-1",
        ownership_basis_points: 4000,
        effective_from: PERIOD_START + 86400000,
        effective_to: null,
      },
    ];
    const bookings = [
      {
        id: "booking-1",
        property_id: "property-1",
        bookingtype: "channex",
        booking_source: "booking.com",
        status: "Paid",
        createdat: PERIOD_START + 1000,
        arrivaldate: PERIOD_START + 5000,
        departuredate: PERIOD_START + 86400000,
        checked_out_at: null,
        cancelled_at: null,
        total_price: 250,
        total_price_minor: "25000",
        currency: "EUR",
        paymentid: "pi_123",
        refunded_amount: 0,
        stripe_refund_id: null,
        refund_status: null,
      },
      {
        id: "booking-2",
        property_id: "property-1",
        bookingtype: "direct",
        booking_source: null,
        status: "Cancelled",
        createdat: PERIOD_START + 2000,
        arrivaldate: PERIOD_START + 6000,
        departuredate: PERIOD_START + 172800000,
        checked_out_at: null,
        cancelled_at: PERIOD_START + 3000,
        total_price: 100,
        total_price_minor: "10000",
        currency: "EUR",
        refund_requested_amount: "5000",
        paymentid: "pi_456",
        refunded_amount: "5000",
        stripe_refund_id: "re_123",
        refund_status: "succeeded",
      },
      { id: "booking-3", property_id: "property-1", bookingtype: "direct", total_price: 75 },
    ];
    const invoices = [{
      id: "invoice-1",
      invoice_number: "INV-2026-000001",
      booking_id: "booking-1",
      property_id: "property-1",
      arrival_date: PERIOD_START,
      departure_date: PERIOD_END,
      currency: "EUR",
      rate_per_night_minor: "6250",
      gross_amount: "250.00",
      gross_amount_minor: "25000",
      commission_amount: "25.00",
      commission_amount_minor: "2500",
      net_amount: "225.00",
      net_amount_minor: "22500",
      status: "finalized",
      created_at: PERIOD_START,
    }];
    const { repository, service } = createService({
      assignments,
      bookings,
      invoices,
      properties: [{ id: "property-1", title: "Canal House", hostId: "host-1" }],
    });

    const result = await service.getFinancialSourceData("host-1", QUERY);

    expect(repository.findOwnerByIdAndHost).toHaveBeenCalledWith(OWNER_ID, "host-1");
    expect(repository.findAssignmentsByOwnerAndHostForPeriod).toHaveBeenCalledWith(
      OWNER_ID,
      "host-1",
      PERIOD_START,
      PERIOD_END
    );
    expect(repository.findPropertyTitlesByIds).toHaveBeenCalledWith(["property-1"], "host-1");
    expect(repository.findBookingFinancialCandidates).toHaveBeenCalledWith({
      hostId: "host-1",
      propertyIds: ["property-1"],
      periodStartMs: PERIOD_START,
      periodEndMs: PERIOD_END,
      limit: 2,
      offset: 4,
    });
    expect(repository.findInvoiceFinancialSnapshots).toHaveBeenCalledWith(["booking-1", "booking-2"], "host-1");
    expect(result.owner).toEqual({ id: OWNER_ID, owner_type: "individual", status: "active" });
    expect(result.owner).not.toHaveProperty("email");
    expect(result.ownershipAssignments).toEqual([
      {
        ownerId: OWNER_ID,
        propertyId: "property-1",
        propertyTitle: "Canal House",
        ownershipBasisPoints: 6000,
        effectiveFromMs: PERIOD_START - 86400000,
        effectiveToMs: PERIOD_START + 86400000,
      },
      {
        ownerId: OWNER_ID,
        propertyId: "property-1",
        propertyTitle: "Canal House",
        ownershipBasisPoints: 4000,
        effectiveFromMs: PERIOD_START + 86400000,
        effectiveToMs: null,
      },
    ]);
    expect(result.bookingCandidates).toHaveLength(2);
    expect(result.bookingCandidates[0]).toMatchObject({
      bookingId: "booking-1",
      propertyTitle: "Canal House",
      rawTotalPrice: 250,
      rawTotalPriceMinor: "25000",
      currency: "EUR",
      paymentReference: "pi_123",
    });
    expect(result.bookingCandidates[1]).toMatchObject({
      bookingId: "booking-2",
      rawRefundRequestedAmount: "5000",
      rawRefundedAmount: "5000",
      stripeRefundId: "re_123",
      refundStatus: "succeeded",
    });
    expect(result.invoiceSnapshots).toEqual([{
      invoiceId: "invoice-1",
      invoiceNumber: "INV-2026-000001",
      bookingId: "booking-1",
      propertyId: "property-1",
      propertyTitle: "Canal House",
      arrivalDateMs: PERIOD_START,
      departureDateMs: PERIOD_END,
      currency: "EUR",
      ratePerNightMinor: "6250",
      grossAmount: "250.00",
      grossAmountMinor: "25000",
      commissionAmount: "25.00",
      commissionAmountMinor: "2500",
      netAmount: "225.00",
      netAmountMinor: "22500",
      status: "finalized",
      createdAtMs: PERIOD_START,
    }]);
    expect(result).not.toHaveProperty("totals");
    expect(repository.findPropertyTitlesByIds).toHaveBeenCalledTimes(1);
    expect(result).not.toHaveProperty("netOwnerEarnings");
    expect(result.pagination).toEqual({ limit: 2, offset: 4, returned: 2, hasMore: true, nextOffset: 6 });
    expect(result.dataQuality.missingCurrencyBookingIds).toEqual([]);
    expect(result.dataQuality.missingChannexCurrencyBookingIds).toEqual([]);
    expect(result.dataQuality.missingMinorUnitAmountBookingIds).toEqual([]);
    expect(result.dataQuality.limitationCodes).toEqual([
      "accounting_period_attribution_unapproved",
      "stripe_settlement_data_unavailable",
      "property_expense_ledger_unavailable",
      "invoice_commission_not_authoritative",
      "historical_invoice_snapshots_incomplete",
      "historical_booking_minor_units_missing",
      "historical_refund_amounts_need_reconciliation",
      "tax_fee_ownership_rounding_policy_unapproved",
    ]);
    expect(result.dataQuality.limitations.join(" ")).toMatch(/accounting-period attribution policy has not been selected/i);
  });

  test("keeps source records available and logs when the optional property-title lookup fails", async () => {
    const assignments = [{ owner_id: OWNER_ID, property_id: "property-1", ownership_basis_points: 10000, effective_from: PERIOD_START, effective_to: null }];
    const bookings = [{
      id: "booking-without-title",
      property_id: "property-1",
      bookingtype: "direct",
      status: "checked_out",
      createdat: PERIOD_START,
      arrivaldate: PERIOD_START + 1000,
      departuredate: PERIOD_START + 86400000,
      total_price: 75,
      total_price_minor: "7500",
      currency: "EUR",
    }];
    const { repository, service } = createService({ assignments, bookings });
    const titleLookupError = new Error("property title lookup unavailable");
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    repository.findPropertyTitlesByIds.mockRejectedValueOnce(titleLookupError);

    const result = await service.getFinancialSourceData("host-1", QUERY);

    expect(result.ownershipAssignments).toEqual([
      expect.objectContaining({ propertyId: "property-1", propertyTitle: null }),
    ]);
    expect(result.bookingCandidates).toEqual([
      expect.objectContaining({ bookingId: "booking-without-title", propertyId: "property-1", propertyTitle: null }),
    ]);
    expect(result.dataQuality.limitationCodes).toHaveLength(8);
    expect(result.dataQuality.limitations).toHaveLength(8);
    expect(errorSpy).toHaveBeenCalledWith("Owner statement property-title lookup failed.", titleLookupError);
    errorSpy.mockRestore();
  });

  test("reports legacy amounts without exact minor-unit snapshots on the returned page", async () => {
    const assignments = [{ owner_id: OWNER_ID, property_id: "property-1" }];
    const bookings = [
      {
        id: "legacy-booking",
        property_id: "property-1",
        bookingtype: "direct",
        total_price: 75,
        total_price_minor: null,
        currency: "EUR",
        createdat: PERIOD_START,
      },
      {
        id: "missing-all-amounts",
        property_id: "property-1",
        bookingtype: "channex",
        total_price: null,
        total_price_minor: null,
        currency: null,
        createdat: PERIOD_START + 1,
      },
    ];
    const { service } = createService({ assignments, bookings });

    const result = await service.getFinancialSourceData("host-1", { ...QUERY, limit: "5" });

    expect(result.dataQuality.missingMinorUnitAmountBookingIds).toEqual([
      "legacy-booking",
      "missing-all-amounts",
    ]);
  });

  test("reports amount and currency readiness without treating it as accounting approval", async () => {
    const assignments = [{ owner_id: OWNER_ID, property_id: "property-1" }];
    const bookings = [
      {
        id: "complete-booking",
        property_id: "property-1",
        bookingtype: "direct",
        total_price_minor: "12500",
        currency: "EUR",
        createdat: PERIOD_START,
      },
      {
        id: "missing-currency",
        property_id: "property-1",
        bookingtype: "channex",
        total_price_minor: "9000",
        currency: null,
        refund_requested_amount: "10.00",
        createdat: PERIOD_START + 1,
      },
      {
        id: "invalid-minor-units",
        property_id: "property-1",
        bookingtype: "direct",
        total_price_minor: "12.50",
        currency: "EUR",
        createdat: PERIOD_START + 2,
      },
    ];
    const invoices = [
      {
        id: "partial-invoice",
        booking_id: "complete-booking",
        currency: "EUR",
        rate_per_night_minor: "6250",
        gross_amount_minor: "12500",
        commission_amount_minor: null,
        net_amount_minor: "11250",
      },
    ];
    const { service } = createService({ assignments, bookings, invoices });

    const result = await service.getFinancialSourceData("host-1", { ...QUERY, limit: "5" });

    expect(result.dataQuality.sourceReadiness).toEqual({
      calculationEnabled: false,
      bookings: [
        {
          bookingId: "complete-booking",
          amountAndCurrencyStatus: "complete",
          blockers: [],
          refundReviewRequired: false,
        },
        {
          bookingId: "missing-currency",
          amountAndCurrencyStatus: "incomplete",
          blockers: ["missing_or_invalid_currency"],
          refundReviewRequired: true,
        },
        {
          bookingId: "invalid-minor-units",
          amountAndCurrencyStatus: "incomplete",
          blockers: ["invalid_minor_unit_amount"],
          refundReviewRequired: false,
        },
      ],
      invoices: [
        {
          invoiceId: "partial-invoice",
          role: "supplemental_only",
          missingFields: ["commissionAmountMinor"],
        },
      ],
      summary: {
        bookingCount: 3,
        bookingsWithCompleteAmountAndCurrency: 1,
        bookingsWithBlockers: 2,
        bookingsRequiringRefundReview: 1,
        invoiceCount: 1,
        invoicesWithMissingSnapshotFields: 1,
      },
    });
  });

  test("does not query bookings or invoices when the owner has no ownership periods in the window", async () => {
    const { repository, service } = createService({ assignments: [] });

    const result = await service.getFinancialSourceData("host-1", QUERY);

    expect(result.ownershipAssignments).toEqual([]);
    expect(result.bookingCandidates).toEqual([]);
    expect(result.invoiceSnapshots).toEqual([]);
    expect(repository.findBookingFinancialCandidates).not.toHaveBeenCalled();
    expect(repository.findInvoiceFinancialSnapshots).not.toHaveBeenCalled();
    expect(result.pagination).toEqual({ limit: 2, offset: 4, returned: 0, hasMore: false, nextOffset: null });
  });

  test("returns 404 when the owner does not belong to the authenticated host", async () => {
    const { repository, service } = createService({ owner: null });

    await expect(service.getFinancialSourceData("host-1", QUERY)).rejects.toThrow(NotFoundException);
    expect(repository.findAssignmentsByOwnerAndHostForPeriod).not.toHaveBeenCalled();
  });
});
