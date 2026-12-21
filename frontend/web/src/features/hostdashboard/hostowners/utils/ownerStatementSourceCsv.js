const CSV_COLUMNS = [
  "record_type",
  "owner_id",
  "reporting_period_start_utc",
  "reporting_period_end_exclusive_utc",
  "record_id",
  "booking_id",
  "invoice_number",
  "property_id",
  "property_title",
  "status",
  "source_type",
  "stay_start_utc",
  "stay_end_utc",
  "currency",
  "amount_major_units",
  "amount_minor_units",
  "nightly_rate_minor_units",
  "commission_major_units",
  "commission_minor_units",
  "net_major_units",
  "net_minor_units",
  "ownership_basis_points",
  "ownership_valid_from_utc",
  "ownership_valid_to_utc",
  "source_readiness",
  "source_limitation_codes",
  "refund_review_required",
  "preview_is_partial",
];

const formatUtcTimestamp = (value) => {
  if (value === null || value === undefined || value === "") return "";
  const timestamp = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(timestamp) || timestamp < 0) return "";
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
};

const NUMERIC_COLUMNS = new Set([
  "amount_major_units",
  "amount_minor_units",
  "nightly_rate_minor_units",
  "commission_major_units",
  "commission_minor_units",
  "net_major_units",
  "net_minor_units",
  "ownership_basis_points",
]);

const csvCell = (value, column) => {
  const text = value === null || value === undefined ? "" : String(value);
  const isNumericColumn = NUMERIC_COLUMNS.has(column);
  const isValidNumericValue = /^-?\d+(?:\.\d+)?$/.test(text);
  const needsFormulaProtection = isNumericColumn
    ? text !== "" && !isValidNumericValue
    : /^[\t\r\n ]*[=+\-@]/.test(text);
  const safeText = needsFormulaProtection ? "'" + text : text;
  return '"' + safeText.replaceAll('"', '""') + '"';
};

const readinessStatus = (check) => {
  if (!check || !Array.isArray(check.blockers) || typeof check.refundReviewRequired !== "boolean") return "unavailable";
  const warnings = [...check.blockers];
  if (check.refundReviewRequired) warnings.push("refund_review_required");
  return warnings.length === 0 ? "complete" : warnings.join("|");
};

const invoiceReadinessStatus = (check) => {
  if (!check || !Array.isArray(check.missingFields)) return "unavailable";
  const missingFields = check.missingFields;
  return missingFields.length === 0 ? "complete" : missingFields.join("|");
};

const createRow = (values) => CSV_COLUMNS.map((column) => csvCell(values[column], column)).join(",");

export const createOwnerStatementSourceCsv = (data) => {
  if (
    !data ||
    !Array.isArray(data.ownershipAssignments) ||
    !Array.isArray(data.bookingCandidates) ||
    !Array.isArray(data.invoiceSnapshots)
  ) {
    throw new TypeError("Valid owner statement source data is required.");
  }

  const ownerId = data.owner?.id ?? "";
  const periodStart = formatUtcTimestamp(data.reportingWindow?.startInclusiveMs);
  const periodEnd = formatUtcTimestamp(data.reportingWindow?.endExclusiveMs);
  const isPartial = Boolean(data.pagination?.hasMore);
  const sourceLimitationCodes = Array.isArray(data.dataQuality?.limitationCodes)
    ? data.dataQuality.limitationCodes.join("|")
    : "";
  const bookingReadiness = new Map(
    (data.dataQuality?.sourceReadiness?.bookings || []).map((item) => [item.bookingId, item])
  );
  const invoiceReadiness = new Map(
    (data.dataQuality?.sourceReadiness?.invoices || []).map((item) => [item.invoiceId, item])
  );

  const rows = [
    ...data.ownershipAssignments.map((assignment) =>
      createRow({
        record_type: "ownership",
        owner_id: ownerId,
        reporting_period_start_utc: periodStart,
        reporting_period_end_exclusive_utc: periodEnd,
        record_id: assignment.propertyId,
        property_id: assignment.propertyId,
        property_title: assignment.propertyTitle,
        ownership_basis_points: assignment.ownershipBasisPoints,
        ownership_valid_from_utc: formatUtcTimestamp(assignment.effectiveFromMs),
        ownership_valid_to_utc: formatUtcTimestamp(assignment.effectiveToMs),
        source_readiness: "not_applicable",
        source_limitation_codes: sourceLimitationCodes,
        preview_is_partial: isPartial,
      })
    ),
    ...data.bookingCandidates.map((booking) => {
      const check = bookingReadiness.get(booking.bookingId);
      return createRow({
        record_type: "booking",
        owner_id: ownerId,
        reporting_period_start_utc: periodStart,
        reporting_period_end_exclusive_utc: periodEnd,
        record_id: booking.bookingId,
        booking_id: booking.bookingId,
        property_id: booking.propertyId,
        property_title: booking.propertyTitle,
        status: booking.status,
        source_type: [booking.bookingType, booking.bookingSource].filter(Boolean).join("|"),
        stay_start_utc: formatUtcTimestamp(booking.arrivalDateMs),
        stay_end_utc: formatUtcTimestamp(booking.departureDateMs),
        currency: booking.currency,
        amount_major_units: booking.rawTotalPrice,
        amount_minor_units: booking.rawTotalPriceMinor,
        source_readiness: readinessStatus(check),
        source_limitation_codes: sourceLimitationCodes,
        refund_review_required: check ? Boolean(check.refundReviewRequired) : "unavailable",
        preview_is_partial: isPartial,
      });
    }),
    ...data.invoiceSnapshots.map((invoice) => {
      const check = invoiceReadiness.get(invoice.invoiceId);
      return createRow({
        record_type: "invoice",
        owner_id: ownerId,
        reporting_period_start_utc: periodStart,
        reporting_period_end_exclusive_utc: periodEnd,
        record_id: invoice.invoiceId,
        booking_id: invoice.bookingId,
        invoice_number: invoice.invoiceNumber,
        property_id: invoice.propertyId,
        property_title: invoice.propertyTitle,
        status: invoice.status,
        stay_start_utc: formatUtcTimestamp(invoice.arrivalDateMs),
        stay_end_utc: formatUtcTimestamp(invoice.departureDateMs),
        currency: invoice.currency,
        amount_major_units: invoice.grossAmount,
        amount_minor_units: invoice.grossAmountMinor,
        nightly_rate_minor_units: invoice.ratePerNightMinor,
        commission_major_units: invoice.commissionAmount,
        commission_minor_units: invoice.commissionAmountMinor,
        net_major_units: invoice.netAmount,
        net_minor_units: invoice.netAmountMinor,
        source_readiness: invoiceReadinessStatus(check),
        source_limitation_codes: sourceLimitationCodes,
        preview_is_partial: isPartial,
      });
    }),
  ];

  return "\uFEFF" + [CSV_COLUMNS.map((column) => csvCell(column, "header")).join(","), ...rows].join("\r\n");
};

export const downloadOwnerStatementSourceCsv = (data, filename) => {
  const csv = createOwnerStatementSourceCsv(data);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const objectUrl = window.URL.createObjectURL(blob);
  const anchor = window.document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.style.display = "none";
  window.document.body.appendChild(anchor);

  try {
    anchor.click();
  } finally {
    anchor.remove();
    window.URL.revokeObjectURL(objectUrl);
  }
};
