import { parseIntegerMinorUnits } from "./ownerStatementCalculations.js";

const DAY_MS = 86400000;
const isIntegerTimestamp = (value) => Number.isSafeInteger(value) && value >= 0;

const toNonNegativeMinorUnits = (value, field) => {
  let parsed;
  try {
    parsed = parseIntegerMinorUnits(value);
  } catch {
    throw new TypeError(field + " must be an integer amount in minor currency units.");
  }
  if (parsed < 0n) throw new TypeError(field + " cannot be negative.");
  return parsed;
};

const splitAcrossNights = (amount, nights) => {
  const count = BigInt(nights);
  const base = amount / count;
  const remainder = amount % count;
  return Array.from({ length: nights }, (_, index) => base + (BigInt(index) < remainder ? 1n : 0n));
};

const activeSharesForNight = (assignments, propertyId, nightStartMs) => {
  const active = assignments.filter((assignment) =>
    assignment.property_id === propertyId &&
    assignment.effective_from <= nightStartMs &&
    (assignment.effective_to === null || assignment.effective_to === undefined || assignment.effective_to > nightStartMs)
  );
  if (active.length === 0) return [];

  const seenOwners = new Set();
  let totalBasisPoints = 0;
  const ownershipShares = active.map((assignment) => {
    if (typeof assignment.owner_id !== "string" || assignment.owner_id.trim() === "") {
      throw new TypeError("Ownership assignment has no owner id.");
    }
    if (seenOwners.has(assignment.owner_id)) {
      throw new TypeError("A property has duplicate active ownership rows for the same owner.");
    }
    seenOwners.add(assignment.owner_id);
    if (!Number.isSafeInteger(assignment.ownership_basis_points) || assignment.ownership_basis_points < 1 || assignment.ownership_basis_points > 10000) {
      throw new TypeError("Ownership assignments must use basis points between 1 and 10000.");
    }
    totalBasisPoints += assignment.ownership_basis_points;
    return { ownerId: assignment.owner_id, ownershipBasisPoints: assignment.ownership_basis_points };
  });
  if (totalBasisPoints !== 10000) {
    throw new TypeError("Ownership for property " + propertyId + " on " + new Date(nightStartMs).toISOString().slice(0, 10) + " must total exactly 10000 basis points.");
  }
  return ownershipShares;
};

const makeLine = ({ amountMinorUnits, kind, ownershipShares, lineId, sourceId, sourceType, description, currency }) => ({
  lineId,
  sourceId,
  sourceType,
  description,
  kind,
  currency,
  amountMinorUnits: amountMinorUnits.toString(),
  ownershipShares,
});

const validateBuildInput = ({ ownerId, periodStartMs, periodEndMs, currency, bookingCandidates, invoiceSnapshots, ownershipAssignments }) => {
  if (typeof ownerId !== "string" || ownerId.trim() === "") throw new TypeError("ownerId is required.");
  if (!isIntegerTimestamp(periodStartMs) || !isIntegerTimestamp(periodEndMs) || periodEndMs <= periodStartMs) {
    throw new TypeError("A valid half-open reporting period is required.");
  }
  if (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) throw new TypeError("A valid statement currency is required.");
  if (!Array.isArray(bookingCandidates) || !Array.isArray(invoiceSnapshots) || !Array.isArray(ownershipAssignments)) {
    throw new TypeError("Booking, invoice and ownership source records must be arrays.");
  }
};

const indexInvoicesByBooking = (invoiceSnapshots) => {
  const invoicesByBooking = new Map();
  for (const invoice of invoiceSnapshots) {
    const records = invoicesByBooking.get(invoice.bookingId) ?? [];
    records.push(invoice);
    invoicesByBooking.set(invoice.bookingId, records);
  }
  return invoicesByBooking;
};

const validateBookingPeriod = (booking, periodStartMs, periodEndMs) => {
  if (booking.propertyId === null || booking.propertyId === undefined) return { skip: true };
  const arrival = booking.arrivalDateMs;
  const departure = booking.departureDateMs;
  if (!isIntegerTimestamp(arrival) || !isIntegerTimestamp(departure) || departure <= arrival) {
    return { blocker: { code: "invalid_stay_dates", sourceId: booking.bookingId } };
  }
  if (arrival % DAY_MS !== 0 || departure % DAY_MS !== 0) {
    return { blocker: { code: "stay_dates_not_utc_midnight", sourceId: booking.bookingId } };
  }
  if (arrival >= periodEndMs || departure <= periodStartMs) return { skip: true };
  if (String(booking.status || "").toLowerCase() !== "paid" ||
      !isIntegerTimestamp(booking.checkedOutAtMs) || booking.cancelledAtMs) {
    return { warning: { code: "booking_not_completed", sourceId: booking.bookingId } };
  }
  return { arrival, departure };
};

export const hasOwnerShareForBooking = ({
  booking,
  ownerId,
  periodStartMs,
  periodEndMs,
  ownershipAssignments,
}) => {
  if (!booking || !Array.isArray(ownershipAssignments)) return false;
  const arrival = booking.arrivalDateMs;
  const departure = booking.departureDateMs;
  if (!isIntegerTimestamp(arrival) || !isIntegerTimestamp(departure) || departure <= arrival) return false;

  for (let nightStartMs = arrival; nightStartMs < departure; nightStartMs += DAY_MS) {
    if (nightStartMs < periodStartMs || nightStartMs >= periodEndMs) continue;
    const ownerHasNight = ownershipAssignments.some((assignment) =>
      assignment.property_id === booking.propertyId &&
      assignment.owner_id === ownerId &&
      assignment.effective_from <= nightStartMs &&
      (assignment.effective_to === null || assignment.effective_to === undefined || assignment.effective_to > nightStartMs)
    );
    if (ownerHasNight) return true;
  }
  return false;
};



const invoiceLinkIssue = (booking, linkedInvoices) => {
  if (linkedInvoices.length === 1) return null;
  return {
    code: linkedInvoices.length === 0 ? "finalized_invoice_missing" : "multiple_invoices_for_booking",
    sourceId: booking.bookingId,
  };
};

const invoicePropertyIssue = (booking, invoice) => {
  if (invoice.propertyId !== undefined && invoice.propertyId !== booking.propertyId) {
    return { code: "invoice_property_mismatch", sourceId: invoice.invoiceId };
  }
  return null;
};

const invoiceStayDateIssue = (invoice, arrival, departure) => {
  if ((invoice.arrivalDateMs !== undefined && invoice.arrivalDateMs !== arrival) ||
      (invoice.departureDateMs !== undefined && invoice.departureDateMs !== departure)) {
    return { code: "invoice_stay_dates_mismatch", sourceId: invoice.invoiceId };
  }
  return null;
};

const invoiceStatusIssue = (invoice) => {
  if (String(invoice.status || "").toLowerCase() !== "finalized") {
    return { code: "invoice_not_finalized", sourceId: invoice.invoiceId };
  }
  return null;
};

const invoiceCurrencyIssue = (invoice, currency) => {
  const validCurrency = typeof invoice.currency === "string" &&
    /^[A-Z]{3}$/i.test(invoice.currency) &&
    invoice.currency.toUpperCase() === currency;
  return validCurrency ? null : { code: "invoice_currency_mismatch", sourceId: invoice.invoiceId };
};

const getStayNights = (booking, invoice, arrival, departure) => {
  const nights = (departure - arrival) / DAY_MS;
  if (!Number.isSafeInteger(nights) || nights < 1) {
    return { blocker: { code: "invalid_stay_nights", sourceId: booking.bookingId } };
  }
  if (invoice.nights !== undefined && invoice.nights !== null && invoice.nights !== nights) {
    return { blocker: { code: "invoice_stay_length_mismatch", sourceId: invoice.invoiceId } };
  }
  if (booking.currency && booking.currency.toUpperCase() !== invoice.currency.toUpperCase()) {
    return { blocker: { code: "booking_invoice_currency_mismatch", sourceId: invoice.invoiceId } };
  }
  if (!Number.isSafeInteger(invoice.nights) || invoice.nights !== nights) {
    return { blocker: { code: "invoice_stay_length_mismatch", sourceId: invoice.invoiceId } };
  }
  return { nights };
};

const validateInvoiceForBooking = (booking, linkedInvoices, arrival, departure, currency) => {
  const linkIssue = invoiceLinkIssue(booking, linkedInvoices);
  if (linkIssue) return { blocker: linkIssue };
  const invoice = linkedInvoices[0];
  const issue = invoicePropertyIssue(booking, invoice) ||
    invoiceStayDateIssue(invoice, arrival, departure) ||
    invoiceStatusIssue(invoice) ||
    invoiceCurrencyIssue(invoice, currency);
  if (issue) return { blocker: issue };
  const stay = getStayNights(booking, invoice, arrival, departure);
  if (stay.blocker) return stay;
  return { invoice, nights: stay.nights };
};

const resolveBookingAmounts = (booking, invoice) => {
  let grossAmount;
  try {
    grossAmount = toNonNegativeMinorUnits(invoice.grossAmountMinor, "invoice.grossAmountMinor");
  } catch {
    return { blocker: { code: "invoice_minor_unit_snapshot_missing_or_invalid", sourceId: invoice.invoiceId } };
  }

  const refundStatus = String(booking.refundStatus || "").toLowerCase();
  const hasConfirmedRefund = refundStatus === "refunded" &&
    typeof booking.stripeRefundId === "string" && booking.stripeRefundId.trim() !== "";
  let refundAmount = 0n;
  if (hasConfirmedRefund) {
    try {
      refundAmount = toNonNegativeMinorUnits(booking.rawRefundedAmount, "booking.rawRefundedAmount");
    } catch {
      return { blocker: { code: "confirmed_refund_amount_missing_or_invalid", sourceId: booking.bookingId } };
    }
    if (refundAmount > grossAmount) {
      return { blocker: { code: "refund_exceeds_invoice_gross", sourceId: booking.bookingId } };
    }
  }
  const hasUnconfirmedRefundData = Number(booking.rawRefundRequestedAmount) > 0 ||
    Number(booking.rawRefundedAmount) > 0 || booking.refundStatus || booking.stripeRefundId;
  const warning = !hasConfirmedRefund && hasUnconfirmedRefundData
    ? { code: "refund_not_confirmed_excluded", sourceId: booking.bookingId }
    : null;
  return { grossAmount, refundAmount, warning };
};

const appendBookingLines = ({
  booking, invoice, nights, grossAmount, refundAmount, ownerId,
  periodStartMs, periodEndMs, ownershipAssignments, currency, lines,
}) => {
  const nightlyGross = splitAcrossNights(grossAmount, nights);
  const nightlyRefund = splitAcrossNights(refundAmount, nights);
  let included = false;

  for (let index = 0; index < nights; index += 1) {
    const nightStartMs = booking.arrivalDateMs + index * DAY_MS;
    if (nightStartMs < periodStartMs || nightStartMs >= periodEndMs) continue;
    const ownershipShares = activeSharesForNight(ownershipAssignments, booking.propertyId, nightStartMs);
    if (!ownershipShares.some((share) => share.ownerId === ownerId)) continue;

    lines.push(makeLine({
      amountMinorUnits: nightlyGross[index],
      kind: "income",
      ownershipShares,
      lineId: booking.bookingId + ":" + nightStartMs + ":gross",
      sourceId: invoice.invoiceId,
      sourceType: "invoice",
      description: "Accommodation revenue · " + booking.bookingId + " · " + new Date(nightStartMs).toISOString().slice(0, 10),
      currency,
    }));
    if (nightlyRefund[index] > 0n) {
      lines.push(makeLine({
        amountMinorUnits: nightlyRefund[index],
        kind: "deduction",
        ownershipShares,
        lineId: booking.bookingId + ":" + nightStartMs + ":refund",
        sourceId: booking.stripeRefundId,
        sourceType: "stripe-refund",
        description: "Confirmed refund · " + booking.bookingId + " · " + new Date(nightStartMs).toISOString().slice(0, 10),
        currency,
      }));
    }
    included = true;
  }
  return included;
};

const processBooking = ({
  booking, ownerId, periodStartMs, periodEndMs, currency,
  invoicesByBooking, ownershipAssignments, lines,
}) => {
  const period = validateBookingPeriod(booking, periodStartMs, periodEndMs);
  if (period.skip || period.blocker || period.warning) return period;
  const hasOwnerNight = hasOwnerShareForBooking({
    booking,
    ownerId,
    periodStartMs,
    periodEndMs,
    ownershipAssignments,
  });
  if (!hasOwnerNight) return { skip: true };

  const invoiceResult = validateInvoiceForBooking(
    booking,
    invoicesByBooking.get(booking.bookingId) ?? [],
    period.arrival,
    period.departure,
    currency
  );
  if (invoiceResult.blocker) return invoiceResult;

  const amounts = resolveBookingAmounts(booking, invoiceResult.invoice);
  if (amounts.blocker) return amounts;

  const included = appendBookingLines({
    booking,
    invoice: invoiceResult.invoice,
    nights: invoiceResult.nights,
    grossAmount: amounts.grossAmount,
    refundAmount: amounts.refundAmount,
    ownerId,
    periodStartMs,
    periodEndMs,
    ownershipAssignments,
    currency,
    lines,
  });
  return { included, warning: amounts.warning };
};

const summarizeBlockers = (blockers) => {
  const summary = blockers.slice(0, 5)
    .map((blocker) => blocker.code + " (" + blocker.sourceId + ")")
    .join(", ");
  throw new Error("Owner statement generation is blocked by incomplete source data: " + summary + ".");
};

const addPolicyWarnings = (warnings) => {
  warnings.push(
    { code: "commission_not_applied", message: "No authoritative owner/property commission agreement is available; earnings are before manager commission." },
    { code: "expenses_and_channel_fees_not_applied", message: "Approved property expenses and fee-responsibility records are unavailable; no expense or channel-fee deductions are included." },
    { code: "taxes_not_classified", message: "Tax components are not separately classified in the available invoice source; totals are before tax classification." },
    { code: "payment_allocations_unavailable", message: "Stripe settlement and owner payment allocations are unavailable; paid, outstanding and opening balances are not calculated." }
  );
};

export const buildOwnerStatementLines = (input) => {
  validateBuildInput(input);
  const {
    ownerId, periodStartMs, periodEndMs, currency,
    bookingCandidates, invoiceSnapshots, ownershipAssignments,
  } = input;
  const invoicesByBooking = indexInvoicesByBooking(invoiceSnapshots);
  const lines = [];
  const warnings = [];
  const blockers = [];
  const includedBookingIds = [];
  const seenBookings = new Set();

  for (const booking of bookingCandidates) {
    if (seenBookings.has(booking.bookingId)) {
      blockers.push({ code: "duplicate_booking_candidate", sourceId: booking.bookingId });
      continue;
    }
    seenBookings.add(booking.bookingId);

    const result = processBooking({
      booking,
      ownerId,
      periodStartMs,
      periodEndMs,
      currency,
      invoicesByBooking,
      ownershipAssignments,
      lines,
    });
    if (result.blocker) blockers.push(result.blocker);
    if (result.warning) warnings.push(result.warning);
    if (result.included) includedBookingIds.push(booking.bookingId);
  }

  if (blockers.length > 0) summarizeBlockers(blockers);
  addPolicyWarnings(warnings);
  return { lines, warnings, includedBookingIds };
};
