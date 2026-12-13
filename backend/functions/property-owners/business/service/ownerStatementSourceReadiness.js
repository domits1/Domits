const hasCurrencyCode = (value) => typeof value === "string" && /^[A-Z]{3}$/i.test(value.trim());

const isNonNegativeMinorUnitInteger = (value) => {
  if (typeof value === "bigint") return value >= 0n;
  if (typeof value === "number") return Number.isSafeInteger(value) && value >= 0;
  return typeof value === "string" && /^(0|[1-9][0-9]*)$/.test(value);
};

const hasNonZeroAmount = (value) => {
  if (value === null || value === undefined || value === "") return false;
  const amount = Number(value);
  return !Number.isFinite(amount) || amount !== 0;
};

export const assessOwnerStatementSourceReadiness = ({ bookingCandidates = [], invoiceSnapshots = [] }) => {
  const bookings = bookingCandidates.map((booking) => {
    const blockers = [];
    const amountPresent = booking.rawTotalPriceMinor !== null && booking.rawTotalPriceMinor !== undefined;

    if (!hasCurrencyCode(booking.currency)) blockers.push("missing_or_invalid_currency");
    if (!amountPresent) blockers.push("missing_minor_unit_amount");
    else if (!isNonNegativeMinorUnitInteger(booking.rawTotalPriceMinor)) blockers.push("invalid_minor_unit_amount");

    const refundReviewRequired =
      hasNonZeroAmount(booking.rawRefundRequestedAmount) ||
      hasNonZeroAmount(booking.rawRefundedAmount) ||
      Boolean(booking.stripeRefundId) ||
      Boolean(booking.refundStatus);

    return {
      bookingId: booking.bookingId,
      amountAndCurrencyStatus: blockers.length === 0 ? "complete" : "incomplete",
      blockers,
      refundReviewRequired,
    };
  });

  const invoices = invoiceSnapshots.map((invoice) => {
    const missingFields = [];
    if (!hasCurrencyCode(invoice.currency)) missingFields.push("currency");
    for (const field of ["ratePerNightMinor", "grossAmountMinor", "commissionAmountMinor", "netAmountMinor"]) {
      if (invoice[field] === null || invoice[field] === undefined || !isNonNegativeMinorUnitInteger(invoice[field])) {
        missingFields.push(field);
      }
    }
    return {
      invoiceId: invoice.invoiceId,
      role: "supplemental_only",
      missingFields,
    };
  });

  return {
    calculationEnabled: false,
    bookings,
    invoices,
    summary: {
      bookingCount: bookings.length,
      bookingsWithCompleteAmountAndCurrency: bookings.filter((booking) => booking.amountAndCurrencyStatus === "complete").length,
      bookingsWithBlockers: bookings.filter((booking) => booking.blockers.length > 0).length,
      bookingsRequiringRefundReview: bookings.filter((booking) => booking.refundReviewRequired).length,
      invoiceCount: invoices.length,
      invoicesWithMissingSnapshotFields: invoices.filter((invoice) => invoice.missingFields.length > 0).length,
    },
  };
};
