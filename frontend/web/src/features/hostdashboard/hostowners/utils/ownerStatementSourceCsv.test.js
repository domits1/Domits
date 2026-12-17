const {
  createOwnerStatementSourceCsv,
} = require("./ownerStatementSourceCsv.js");

const sourceData = (overrides = {}) => ({
  owner: { id: "owner-1" },
  reportingWindow: {
    startInclusiveMs: Date.UTC(2026, 11, 1),
    endExclusiveMs: Date.UTC(2027, 0, 1),
  },
  pagination: { hasMore: false },
  ownershipAssignments: [
    {
      propertyId: "property-1",
      propertyTitle: "Canal House",
      ownershipBasisPoints: 6000,
      effectiveFromMs: Date.UTC(2026, 0, 1),
      effectiveToMs: null,
    },
  ],
  bookingCandidates: [
    {
      bookingId: "booking-1",
      propertyId: "property-1",
      propertyTitle: "Canal House",
      bookingType: "channex",
      status: "checked_out",
      arrivalDateMs: Date.UTC(2026, 11, 10),
      departureDateMs: Date.UTC(2026, 11, 12),
      rawTotalPrice: "125.00",
      rawTotalPriceMinor: "12500",
      currency: "EUR",
    },
  ],
  invoiceSnapshots: [
    {
      invoiceId: "invoice-1",
      invoiceNumber: "INV-001",
      bookingId: "booking-1",
      propertyId: "property-1",
      propertyTitle: "Canal House",
      arrivalDateMs: Date.UTC(2026, 11, 10),
      departureDateMs: Date.UTC(2026, 11, 12),
      currency: "EUR",
      grossAmount: "125.00",
      grossAmountMinor: "12500",
      ratePerNightMinor: "6250",
      commissionAmount: "12.50",
      commissionAmountMinor: "1250",
      netAmount: "112.50",
      netAmountMinor: "11250",
      status: "issued",
    },
  ],
  dataQuality: {
    limitationCodes: ["accounting_period_attribution_unapproved", "stripe_settlement_data_unavailable"],
    sourceReadiness: {
      bookings: [
        {
          bookingId: "booking-1",
          blockers: ["missing_minor_unit_amount"],
          refundReviewRequired: true,
        },
      ],
      invoices: [
        { invoiceId: "invoice-1", missingFields: ["commissionAmountMinor"] },
      ],
    },
  },
  ...overrides,
});

describe("createOwnerStatementSourceCsv", () => {
  test("exports ownership, booking and invoice source rows with exact amounts", () => {
    const csv = createOwnerStatementSourceCsv(sourceData());

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"record_type","owner_id","reporting_period_start_utc"');
    expect(csv).toContain('"ownership"');
    expect(csv).toContain('"booking"');
    expect(csv).toContain('"invoice"');
    expect(csv).toContain('"125.00"');
    expect(csv).toContain('"12500"');
    expect(csv).toContain('"6250"');
    expect(csv).toContain('"1250"');
    expect(csv).toContain('"11250"');
    expect(csv).toContain('"missing_minor_unit_amount|refund_review_required"');
    expect(csv).toContain('"accounting_period_attribution_unapproved|stripe_settlement_data_unavailable"');
    expect(csv).toContain('"commissionAmountMinor"');
    expect(csv).toContain('"2026-12-01T00:00:00.000Z"');
    expect(csv).toContain('"2027-01-01T00:00:00.000Z"');
  });

  test("marks the partial-preview column independently of refund review", () => {
    const data = sourceData();
    const partialCsv = createOwnerStatementSourceCsv({
      ...data,
      pagination: { hasMore: true },
    });
    const completeCsv = createOwnerStatementSourceCsv({
      ...data,
      pagination: { hasMore: false },
    });

    const bookingCells = (csv) => {
      const rows = csv.slice(1).split(String.fromCharCode(13, 10));
      const header = rows[0].split(",");
      const bookingRow = rows.find((row) => row.startsWith('"booking",')).split(",");
      return { header, bookingRow };
    };

    const { header: partialHeader, bookingRow: partialBookingRow } = bookingCells(partialCsv);
    const { header: completeHeader, bookingRow: completeBookingRow } = bookingCells(completeCsv);
    const partialIndex = partialHeader.indexOf('"preview_is_partial"');
    const partialRefundIndex = partialHeader.indexOf('"refund_review_required"');
    const completeIndex = completeHeader.indexOf('"preview_is_partial"');
    const completeRefundIndex = completeHeader.indexOf('"refund_review_required"');

    expect(partialBookingRow[partialRefundIndex]).toBe('"true"');
    expect(partialBookingRow[partialIndex]).toBe('"true"');
    expect(completeBookingRow[completeRefundIndex]).toBe('"true"');
    expect(completeBookingRow[completeIndex]).toBe('"false"');
  });
  test("escapes quotes and prefixes formula-like property names", () => {
    const csv = createOwnerStatementSourceCsv({
      ...sourceData(),
      ownershipAssignments: [
        {
          propertyId: "property-1",
          propertyTitle: '=HYPERLINK("https://example.com")',
          ownershipBasisPoints: 10000,
          effectiveFromMs: Date.UTC(2026, 0, 1),
          effectiveToMs: null,
        },
      ],
      bookingCandidates: [],
      invoiceSnapshots: [],
      dataQuality: { sourceReadiness: { bookings: [], invoices: [] } },
    });

    expect(csv).toContain('"\'=HYPERLINK(""https://example.com"")"');
  });


  test("preserves valid negative amounts as numeric CSV cells", () => {
    const data = sourceData();
    data.bookingCandidates = [{
      ...data.bookingCandidates[0],
      rawTotalPrice: "-12.50",
      rawTotalPriceMinor: "-1250",
    }];
    const csv = createOwnerStatementSourceCsv(data);
    const rows = csv.slice(1).split("\r\n");
    const header = rows[0].split(",");
    const bookingRow = rows.find((row) => row.startsWith('"booking",')).split(",");
    const amountIndex = header.indexOf('"amount_major_units"');
    const minorIndex = header.indexOf('"amount_minor_units"');

    expect(bookingRow[amountIndex]).toBe('"-12.50"');
    expect(bookingRow[minorIndex]).toBe('"-1250"');
  });

  test("marks booking and invoice readiness unavailable when required fields are missing", () => {
    const csv = createOwnerStatementSourceCsv({
      ...sourceData(),
      dataQuality: {
        sourceReadiness: {
          bookings: [{ bookingId: "booking-1" }],
          invoices: [{ invoiceId: "invoice-1" }],
        },
      },
    });

    const rows = csv.slice(1).split(String.fromCharCode(13, 10));
    const header = rows[0].split(",");
    const readinessIndex = header.indexOf('"source_readiness"');
    const bookingRow = rows.find((row) => row.startsWith('"booking",')).split(",");
    const invoiceRow = rows.find((row) => row.startsWith('"invoice",')).split(",");

    expect(bookingRow[readinessIndex]).toBe('"unavailable"');
    expect(invoiceRow[readinessIndex]).toBe('"unavailable"');
  });
  test("preserves both booking type and booking source in the source_type column", () => {
    const data = sourceData();
    data.bookingCandidates = [{
      ...data.bookingCandidates[0],
      bookingType: "channex",
      bookingSource: "partner",
    }];

    expect(createOwnerStatementSourceCsv(data)).toContain('"channex|partner"');
  });

  test("marks invoice readiness unavailable when required fields are malformed", () => {
    const data = sourceData();
    data.dataQuality.sourceReadiness.invoices = [{ invoiceId: "invoice-1" }];

    const csv = createOwnerStatementSourceCsv(data);
    const rows = csv.slice(1).split("\r\n");
    const header = rows[0].split(",");
    const invoiceRow = rows.find((row) => row.startsWith('"invoice",')).split(",");
    const readinessIndex = header.indexOf('"source_readiness"');

    expect(invoiceRow[readinessIndex]).toBe('"unavailable"');
  });

  test("marks source readiness unavailable when a matching check is missing", () => {
    const csv = createOwnerStatementSourceCsv({
      ...sourceData(),
      dataQuality: { sourceReadiness: { bookings: [], invoices: [] } },
    });

    expect(csv).toContain('"unavailable"');
  });

  test("rejects a malformed source-data payload", () => {
    expect(() => createOwnerStatementSourceCsv({ bookingCandidates: [] })).toThrow(TypeError);
  });
});
