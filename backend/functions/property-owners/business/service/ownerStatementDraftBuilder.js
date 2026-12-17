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

export const buildOwnerStatementLines = ({
  ownerId,
  periodStartMs,
  periodEndMs,
  currency,
  bookingCandidates,
  invoiceSnapshots,
  ownershipAssignments,
}) => {
  if (typeof ownerId !== "string" || ownerId.trim() === "") throw new TypeError("ownerId is required.");
  if (!isIntegerTimestamp(periodStartMs) || !isIntegerTimestamp(periodEndMs) || periodEndMs <= periodStartMs) {
    throw new TypeError("A valid half-open reporting period is required.");
  }
  if (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) throw new TypeError("A valid statement currency is required.");
  if (!Array.isArray(bookingCandidates) || !Array.isArray(invoiceSnapshots) || !Array.isArray(ownershipAssignments)) {
    throw new TypeError("Booking, invoice and ownership source records must be arrays.");
  }

  const invoicesByBooking = new Map();
  for (const invoice of invoiceSnapshots) {
    const records = invoicesByBooking.get(invoice.bookingId) ?? [];
    records.push(invoice);
    invoicesByBooking.set(invoice.bookingId, records);
  }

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

    if (booking.propertyId === null || booking.propertyId === undefined) continue;
    const arrival = booking.arrivalDateMs;
    const departure = booking.departureDateMs;
    if (!isIntegerTimestamp(arrival) || !isIntegerTimestamp(departure) || departure <= arrival) {
      blockers.push({ code: "invalid_stay_dates", sourceId: booking.bookingId });
      continue;
    }
    if (arrival % DAY_MS !== 0 || departure % DAY_MS !== 0) {
      blockers.push({ code: "stay_dates_not_utc_midnight", sourceId: booking.bookingId });
      continue;
    }
    if (arrival >= periodEndMs || departure <= periodStartMs) continue;

    if (String(booking.status || "").toLowerCase() !== "paid" || !isIntegerTimestamp(booking.checkedOutAtMs) || booking.cancelledAtMs) {
      warnings.push({ code: "booking_not_completed", sourceId: booking.bookingId });
      continue;
    }

    const linkedInvoices = invoicesByBooking.get(booking.bookingId) ?? [];
    if (linkedInvoices.length !== 1) {
      blockers.push({ code: linkedInvoices.length === 0 ? "finalized_invoice_missing" : "multiple_invoices_for_booking", sourceId: booking.bookingId });
      continue;
    }
    const invoice = linkedInvoices[0];
    if (invoice.propertyId !== undefined && invoice.propertyId !== booking.propertyId) {
      blockers.push({ code: "invoice_property_mismatch", sourceId: invoice.invoiceId });
      continue;
    }
    if (
      (invoice.arrivalDateMs !== undefined && invoice.arrivalDateMs !== arrival) ||
      (invoice.departureDateMs !== undefined && invoice.departureDateMs !== departure)
    ) {
      blockers.push({ code: "invoice_stay_dates_mismatch", sourceId: invoice.invoiceId });
      continue;
    }
    if (String(invoice.status || "").toLowerCase() !== "finalized") {
      blockers.push({ code: "invoice_not_finalized", sourceId: invoice.invoiceId });
      continue;
    }
    if (typeof invoice.currency !== "string" || !/^[A-Z]{3}$/i.test(invoice.currency) || invoice.currency.toUpperCase() !== currency) {
      blockers.push({ code: "invoice_currency_mismatch", sourceId: invoice.invoiceId });
      continue;
    }

    const nights = (departure - arrival) / DAY_MS;
    if (!Number.isSafeInteger(nights) || nights < 1) {
      blockers.push({ code: "invalid_stay_nights", sourceId: booking.bookingId });
      continue;
    }
    if (invoice.nights !== undefined && invoice.nights !== null && invoice.nights !== nights) {
      blockers.push({ code: "invoice_stay_length_mismatch", sourceId: invoice.invoiceId });
      continue;
    }

    if (booking.currency && booking.currency.toUpperCase() !== invoice.currency.toUpperCase()) {
      blockers.push({ code: "booking_invoice_currency_mismatch", sourceId: invoice.invoiceId });
      continue;
    }

    if (!Number.isSafeInteger(invoice.nights) || invoice.nights !== nights) {
      blockers.push({ code: "invoice_stay_length_mismatch", sourceId: invoice.invoiceId });
      continue;
    }

    let grossAmount;
    try {
      grossAmount = toNonNegativeMinorUnits(invoice.grossAmountMinor, "invoice.grossAmountMinor");
    } catch {
      blockers.push({ code: "invoice_minor_unit_snapshot_missing_or_invalid", sourceId: invoice.invoiceId });
      continue;
    }

    const refundStatus = String(booking.refundStatus || "").toLowerCase();
    const hasConfirmedRefund = refundStatus === "refunded" && typeof booking.stripeRefundId === "string" && booking.stripeRefundId.trim() !== "";
    let refundAmount = 0n;
    if (hasConfirmedRefund) {
      try {
        refundAmount = toNonNegativeMinorUnits(booking.rawRefundedAmount, "booking.rawRefundedAmount");
      } catch {
        blockers.push({ code: "confirmed_refund_amount_missing_or_invalid", sourceId: booking.bookingId });
        continue;
      }
      if (refundAmount > grossAmount) {
        blockers.push({ code: "refund_exceeds_invoice_gross", sourceId: booking.bookingId });
        continue;
      }
    } else if (booking.rawRefundRequestedAmount || booking.rawRefundedAmount || booking.refundStatus || booking.stripeRefundId) {
      warnings.push({ code: "refund_not_confirmed_excluded", sourceId: booking.bookingId });
    }

    const nightlyGross = splitAcrossNights(grossAmount, nights);
    const nightlyRefund = splitAcrossNights(refundAmount, nights);
    let bookingIncluded = false;

    for (let index = 0; index < nights; index += 1) {
      const nightStartMs = arrival + index * DAY_MS;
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
      bookingIncluded = true;
    }
    if (bookingIncluded) includedBookingIds.push(booking.bookingId);
  }

  if (blockers.length > 0) {
    const summary = blockers.slice(0, 5).map((blocker) => blocker.code + " (" + blocker.sourceId + ")").join(", ");
    throw new Error("Owner statement generation is blocked by incomplete source data: " + summary + ".");
  }
  warnings.push(
    { code: "commission_not_applied", message: "No authoritative owner/property commission agreement is available; earnings are before manager commission." },
    { code: "expenses_and_channel_fees_not_applied", message: "Approved property expenses and fee-responsibility records are unavailable; no expense or channel-fee deductions are included." },
    { code: "taxes_not_classified", message: "Tax components are not separately classified in the available invoice source; totals are before tax classification." },
    { code: "payment_allocations_unavailable", message: "Stripe settlement and owner payment allocations are unavailable; paid, outstanding and opening balances are not calculated." }
  );

  return { lines, warnings, includedBookingIds };
};
