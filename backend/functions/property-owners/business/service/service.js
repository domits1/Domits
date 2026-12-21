import { Repository } from "../../data/repository.js";
import { ConflictException } from "../../util/exception/conflictException.js";
import { NotFoundException } from "../../util/exception/notFoundException.js";
import { ARCHIVED_OWNER_STATUS } from "../../util/ownerConstants.js";
import { assertOwnerId, validateCreateOwner, validatePatchOwner } from "../validation/ownerValidator.js";
import { validateSetShares } from "../validation/shareValidator.js";
import { validateFinancialDataQuery } from "../validation/financialDataValidator.js";
import { assessOwnerStatementSourceReadiness } from "./ownerStatementSourceReadiness.js";
import { OwnerStatementSnapshotRepository } from "../../data/ownerStatementSnapshotRepository.js";
import { calculateOwnerStatementDraft } from "./ownerStatementDraft.js";
import { buildOwnerStatementLines, hasOwnerShareForBooking } from "./ownerStatementDraftBuilder.js";
import { getCurrencyFractionDigits } from "database/money";
import { BadRequestException } from "../../util/exception/badRequestException.js";

const OWNER_NOT_FOUND_MESSAGE = "Owner not found.";
const PROPERTY_NOT_FOUND_MESSAGE = "Property not found.";
const ARCHIVED_OWNER_SHARES_MESSAGE = "Archived owners cannot receive ownership shares.";
const OWNERSHIP_CHANGED_TODAY_MESSAGE =
  "The ownership of this property already changed today. Choose tomorrow or later.";
const HELD_SHARES_MESSAGE = "This owner still holds ownership shares. Set new shares for these properties first.";
const DAY_MS = 86400000;

const OWNER_STATEMENT_SOURCE_LIMITATIONS = Object.freeze([
  {
    code: "accounting_period_attribution_unapproved",
    message: "The accounting-period attribution policy has not been selected. Booking candidates are not final period revenue.",
  },
  {
    code: "stripe_settlement_data_unavailable",
    message: "Stripe charge, balance-transaction and payout records are not fetched; only booking payment references and stored refund fields are returned.",
  },
  {
    code: "property_expense_ledger_unavailable",
    message: "There is no persisted property-expense ledger in the current data model.",
  },
  {
    code: "invoice_commission_not_authoritative",
    message: "Invoice totals remain supplemental records: the invoice flow uses a fixed 10% rate, not an owner-agreement commission source.",
  },
  {
    code: "historical_invoice_snapshots_incomplete",
    message: "Historical invoices may have no recorded currency or minor-unit snapshots; new invoices record both.",
  },
  {
    code: "historical_booking_minor_units_missing",
    message: "Historical booking rows may have no exact minor-unit snapshot until the reviewed backfill is run.",
  },
  {
    code: "historical_refund_amounts_need_reconciliation",
    message: "Historical refunded_amount values may include policy-requested amounts from the old cancellation flow; they require reconciliation before being treated as confirmed refunds.",
  },
  {
    code: "tax_fee_ownership_rounding_policy_unapproved",
    message: "Taxes, fee responsibility, ownership changes during a stay and rounding rules still require Finance/Product decisions.",
  },
]);

const bookingTypeOf = (booking) => String(booking.bookingtype || "").trim().toLowerCase();
const isChannexBooking = (booking) => bookingTypeOf(booking) === "channex";
const isEurFallbackBooking = (booking) =>
  bookingTypeOf(booking) === "direct" || bookingTypeOf(booking) === "inquiry";
const resolveBookingCurrency = (booking) => {
  const storedCurrency = typeof booking.currency === "string" ? booking.currency.trim().toUpperCase() : "";
  if (storedCurrency) {
    return storedCurrency;
  }
  return isEurFallbackBooking(booking) ? "EUR" : null;
};

const toShare = ({ owner_id, ownership_basis_points, effective_from, effective_to }) => ({
  owner_id,
  ownership_basis_points,
  effective_from,
  effective_to,
});

const isCurrentOn = (today) => (row) =>
  row.effective_from <= today && (row.effective_to === null || row.effective_to > today);

const sharesWritableCheck = (ownerIds) => ({ property, owners, changedToday }) => {
  if (!property) {
    throw new NotFoundException(PROPERTY_NOT_FOUND_MESSAGE);
  }
  const foundOwnerIds = new Set(owners.map((owner) => owner.id));
  if (ownerIds.some((ownerId) => !foundOwnerIds.has(ownerId))) {
    throw new NotFoundException(OWNER_NOT_FOUND_MESSAGE);
  }
  if (owners.some((owner) => owner.status === ARCHIVED_OWNER_STATUS)) {
    throw new ConflictException(ARCHIVED_OWNER_SHARES_MESSAGE);
  }
  if (changedToday) {
    throw new ConflictException(OWNERSHIP_CHANGED_TODAY_MESSAGE);
  }
};

const assertArchivable = ({ owner, heldShares }) => {
  if (!owner) {
    throw new NotFoundException(OWNER_NOT_FOUND_MESSAGE);
  }
  if (heldShares.length > 0) {
    throw new ConflictException(HELD_SHARES_MESSAGE);
  }
};

const toProperty = (titles) => ({ property_id, ownership_basis_points, effective_from, effective_to }) => ({
  property_id,
  property_title: titles.get(property_id) ?? null,
  ownership_basis_points,
  effective_from,
  effective_to,
});

const groupPropertiesByOwner = (assignments, titles) => {
  const propertiesByOwner = new Map();
  const toTitledProperty = toProperty(titles);
  for (const assignment of assignments) {
    const properties = propertiesByOwner.get(assignment.owner_id);
    if (properties) {
      properties.push(toTitledProperty(assignment));
    } else {
      propertiesByOwner.set(assignment.owner_id, [toTitledProperty(assignment)]);
    }
  }
  return propertiesByOwner;
};


const compareStrings = (left, right) => left.localeCompare(right);
const comparePropertyIds = (left, right) => (left < right ? -1 : left > right ? 1 : 0);

const validateStatementDraftRequest = (body) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new BadRequestException("A statement draft request body is required.");
  }
  const ownerId = assertOwnerId(body.ownerId);
  const periodStartMs = body.periodStartMs;
  const periodEndMs = body.periodEndMs;
  const requestedPropertyIds = body.propertyIds;
  const idempotencyKey = body.idempotencyKey;
  if (!Number.isSafeInteger(periodStartMs) || !Number.isSafeInteger(periodEndMs) ||
      periodStartMs < 0 || periodEndMs <= periodStartMs) {
    throw new BadRequestException("A valid half-open reporting period is required.");
  }
  if (requestedPropertyIds !== undefined && (
    !Array.isArray(requestedPropertyIds) ||
    requestedPropertyIds.length === 0 ||
    requestedPropertyIds.some((id) => typeof id !== "string" || id.trim() === "" || id !== id.trim())
  )) {
    throw new BadRequestException("Select valid properties or omit the property scope to include all properties assigned during the period.");
  }
  if (typeof idempotencyKey !== "string" || !/^[A-Za-z0-9.-]{1,200}$/.test(idempotencyKey)) {
    throw new BadRequestException("A unique idempotencyKey of at most 200 alphanumeric, dash or dot characters is required.");
  }
  return { ownerId, periodStartMs, periodEndMs, requestedPropertyIds, idempotencyKey };
};

const resolveStatementPropertyScope = (ownerAssignments, requestedPropertyIds) => {
  const ownerPropertyIds = [...new Set(ownerAssignments.map((assignment) => assignment.property_id))].sort(comparePropertyIds);
  const propertyIds = requestedPropertyIds === undefined
    ? ownerPropertyIds
    : [...new Set(requestedPropertyIds)].sort(comparePropertyIds);
  if (requestedPropertyIds !== undefined && propertyIds.length !== requestedPropertyIds.length) {
    throw new BadRequestException("Property ids must be unique.");
  }
  if (propertyIds.length === 0) {
    throw new BadRequestException("This owner has no properties assigned during the reporting period.");
  }
  const ownerPropertyIdSet = new Set(ownerPropertyIds);
  if (propertyIds.some((propertyId) => !ownerPropertyIdSet.has(propertyId))) {
    throw new NotFoundException("One or more selected properties are not assigned to this owner in the reporting period.");
  }
  return { propertyIds };
};

const assertPriorDraftMatchesRequest = (priorSnapshots, { ownerId, periodStartMs, periodEndMs, propertyIds }) => {
  const matches = priorSnapshots.every((snapshot) =>
    snapshot.ownerId === ownerId &&
    snapshot.period?.startMs === periodStartMs &&
    snapshot.period?.endMs === periodEndMs &&
    JSON.stringify(snapshot.propertyIds) === JSON.stringify(propertyIds)
  );
  if (!matches) {
    throw new ConflictException("This idempotency key was already used for a different owner statement request.");
  }
};

const indexPriorDraftsByCurrency = (priorSnapshots) => {
  const priorByCurrency = new Map();
  for (const snapshot of priorSnapshots) {
    if (priorByCurrency.has(snapshot.currency)) {
      throw new ConflictException("The saved request contains duplicate currency snapshots.");
    }
    priorByCurrency.set(snapshot.currency, snapshot);
  }
  return priorByCurrency;
};

const resolvePriorCurrencyScope = (priorSnapshots, priorByCurrency) => {
  const storedScope = priorSnapshots[0]?.snapshot?.currencyScope;
  const priorCurrencyScope = Array.isArray(storedScope) && storedScope.length > 0
    ? [...storedScope]
    : [...priorByCurrency.keys()].sort(compareStrings);
  const inconsistentScope = priorSnapshots.some((snapshot) =>
    JSON.stringify(snapshot.snapshot?.currencyScope || priorCurrencyScope) !== JSON.stringify(priorCurrencyScope)
  );
  if (inconsistentScope) {
    throw new ConflictException("The saved request contains inconsistent currency scopes.");
  }
  return priorCurrencyScope;
};

const loadPriorStatementDrafts = async ({
  snapshotRepository, hostId, idempotencyKey, ownerId,
  periodStartMs, periodEndMs, propertyIds,
}) => {
  const priorSnapshots = await snapshotRepository.findSnapshotsByIdempotencyPrefix({
    hostId,
    idempotencyPrefix: idempotencyKey,
  });
  if (priorSnapshots.length === 0) {
    return { priorSnapshots, priorByCurrency: new Map(), priorCurrencyScope: null, completeResult: null };
  }
  assertPriorDraftMatchesRequest(priorSnapshots, { ownerId, periodStartMs, periodEndMs, propertyIds });
  const priorByCurrency = indexPriorDraftsByCurrency(priorSnapshots);
  const priorCurrencyScope = resolvePriorCurrencyScope(priorSnapshots, priorByCurrency);
  const completeResult = priorCurrencyScope.every((currency) => priorByCurrency.has(currency))
    ? { snapshots: priorCurrencyScope.map((currency) => priorByCurrency.get(currency)), created: false }
    : null;
  return { priorSnapshots, priorByCurrency, priorCurrencyScope, completeResult };
};

const fetchStatementSourceRecords = async ({
  repository, hostId, propertyIds, periodStartMs, periodEndMs,
}) => {
  const ownershipAssignments = await repository.findOwnershipAssignmentsByPropertiesForPeriod(
    propertyIds, hostId, periodStartMs, periodEndMs
  );
  const bookingCandidates = [];
  const pageSize = 500;
  let offset = 0;
  while (true) {
    const page = await repository.findBookingFinancialCandidates({
      hostId, propertyIds, periodStartMs, periodEndMs, limit: pageSize, offset,
    });
    bookingCandidates.push(...page.slice(0, pageSize));
    if (page.length <= pageSize) break;
    offset += pageSize;
    if (offset >= 10000) {
      throw new BadRequestException("This reporting period contains more than 10000 booking candidates. Narrow the period or property scope.");
    }
  }

  const bookingIds = bookingCandidates.map((booking) => booking.id);
  const invoiceRows = bookingIds.length === 0
    ? []
    : await repository.findInvoiceFinancialSnapshots(bookingIds, hostId);
  const mappedBookings = bookingCandidates.map((booking) => ({
    bookingId: booking.id,
    propertyId: booking.property_id,
    status: booking.status,
    currency: resolveBookingCurrency(booking),
    arrivalDateMs: Number(booking.arrivaldate),
    departureDateMs: Number(booking.departuredate),
    checkedOutAtMs: booking.checked_out_at === null || booking.checked_out_at === undefined ? null : Number(booking.checked_out_at),
    cancelledAtMs: booking.cancelled_at === null || booking.cancelled_at === undefined ? null : Number(booking.cancelled_at),
    rawRefundRequestedAmount: booking.refund_requested_amount,
    rawRefundedAmount: booking.refunded_amount,
    stripeRefundId: booking.stripe_refund_id,
    refundStatus: booking.refund_status,
  }));
  const mappedInvoices = invoiceRows.map((invoice) => ({
    invoiceId: invoice.id,
    bookingId: invoice.booking_id,
    propertyId: invoice.property_id,
    arrivalDateMs: Number(invoice.arrival_date),
    departureDateMs: Number(invoice.departure_date),
    currency: invoice.currency,
    grossAmountMinor: invoice.gross_amount_minor,
    nights: invoice.nights,
    status: invoice.status,
  }));
  return { ownershipAssignments, mappedBookings, mappedInvoices };
};

const indexStatementInvoices = (mappedInvoices) => {
  const invoicesByBooking = new Map();
  for (const invoice of mappedInvoices) {
    const rows = invoicesByBooking.get(invoice.bookingId) ?? [];
    rows.push(invoice);
    invoicesByBooking.set(invoice.bookingId, rows);
  }
  return invoicesByBooking;
};

const assertEligibleBookingDates = (completedBookings) => {
  for (const booking of completedBookings) {
    const invalidStay = !Number.isSafeInteger(booking.arrivalDateMs) ||
      !Number.isSafeInteger(booking.departureDateMs) ||
      booking.departureDateMs <= booking.arrivalDateMs;
    if (invalidStay) {
      throw new BadRequestException("A paid, checked-out booking has invalid stay dates: " + booking.bookingId + ".");
    }
  }
};

const assertEligibleInvoices = (eligibleBookings, invoicesByBooking) => {
  const missingInvoiceBookings = eligibleBookings.filter((booking) => {
    const rows = invoicesByBooking.get(booking.bookingId) ?? [];
    return rows.length !== 1 ||
      String(rows[0]?.status || "").toLowerCase() !== "finalized" ||
      typeof rows[0]?.currency !== "string" ||
      !/^[A-Z]{3}$/i.test(rows[0].currency) ||
      rows[0].grossAmountMinor === null ||
      rows[0].grossAmountMinor === undefined;
  });
  if (missingInvoiceBookings.length > 0) {
    throw new BadRequestException(
      "Cannot generate a complete draft: " + missingInvoiceBookings.length +
      " checked-out reservation(s) do not have one finalized invoice with currency and exact gross minor-unit amount. First affected booking: " +
      missingInvoiceBookings[0].bookingId + "."
    );
  }
};

const selectEligibleStatementBookings = ({
  ownerId,
  mappedBookings,
  mappedInvoices,
  ownershipAssignments,
  periodStartMs,
  periodEndMs,
  priorSnapshots,
}) => {
  const completedBookings = mappedBookings.filter((booking) =>
    String(booking.status || "").toLowerCase() === "paid" &&
    Number.isSafeInteger(booking.checkedOutAtMs) &&
    !booking.cancelledAtMs
  );
  assertEligibleBookingDates(completedBookings);
  const overlappingBookings = completedBookings.filter((booking) =>
    booking.arrivalDateMs < periodEndMs && booking.departureDateMs > periodStartMs
  );
  if (overlappingBookings.length === 0) {
    const message = priorSnapshots.length > 0
      ? "The original draft is only partially saved and its remaining source bookings are no longer available."
      : "No paid, checked-out reservations were found for this owner and period.";
    throw new BadRequestException(message);
  }

  const eligibleBookings = overlappingBookings.filter((booking) =>
    hasOwnerShareForBooking({
      booking,
      ownerId,
      periodStartMs,
      periodEndMs,
      ownershipAssignments,
    })
  );
  if (eligibleBookings.length === 0) {
    throw new BadRequestException("No paid, checked-out reservations with ownership nights were found for this owner and period.");
  }

  const invoicesByBooking = indexStatementInvoices(mappedInvoices);
  assertEligibleInvoices(eligibleBookings, invoicesByBooking);
  const sourceCurrencyCodes = [...new Set(eligibleBookings.map((booking) =>
    String(invoicesByBooking.get(booking.bookingId)[0].currency).toUpperCase()
  ))].sort(compareStrings);
  return { eligibleBookings, invoicesByBooking, sourceCurrencyCodes };
};
const buildCurrencyStatementDraft = ({
  ownerId, periodStartMs, periodEndMs, currency, currencyBookings,
  currencyInvoices, ownershipAssignments, clock,
}) => {
  let built;
  try {
    built = buildOwnerStatementLines({
      ownerId, periodStartMs, periodEndMs, currency,
      bookingCandidates: currencyBookings,
      invoiceSnapshots: currencyInvoices,
      ownershipAssignments,
    });
  } catch (error) {
    throw new BadRequestException(error.message);
  }
  if (built.lines.length === 0) return null;

  const fractionDigits = getCurrencyFractionDigits(currency);
  const calculation = calculateOwnerStatementDraft({
    ownerId,
    period: { startMs: periodStartMs, endMs: periodEndMs },
    currency,
    policy: {
      status: "provisional",
      version: "owner-statement-mvp-v1",
      allocationPolicy: "largest-remainder",
      fractionDigits,
    },
    generatedAtMs: clock(),
    lines: built.lines,
  });
  const income = BigInt(calculation.totals.incomeMinorUnits);
  const refunds = BigInt(calculation.totals.deductionsMinorUnits);
  return {
    snapshot: {
      ...calculation,
      policyStatus: "provisional",
      calculationBasis: "finalized-invoice-gross-allocated-by-stay-night",
      includedBookingIds: built.includedBookingIds,
      totals: {
        ...calculation.totals,
        grossOwnerEarningsMinorUnits: calculation.totals.incomeMinorUnits,
        confirmedRefundsMinorUnits: calculation.totals.deductionsMinorUnits,
        preliminaryOwnerEarningsMinorUnits: (income - refunds).toString(),
        completeness: "preliminary",
      },
    },
    warnings: built.warnings,
  };
};

const buildPendingStatementDrafts = ({
  ownerId, periodStartMs, periodEndMs, sourceCurrencyCodes,
  eligibleBookings, invoicesByBooking, mappedInvoices,
  ownershipAssignments, priorByCurrency, clock,
}) => {
  const pendingSnapshots = new Map();
  for (const currency of sourceCurrencyCodes) {
    if (priorByCurrency.has(currency)) continue;
    const currencyBookings = eligibleBookings.filter((booking) =>
      String(invoicesByBooking.get(booking.bookingId)[0].currency).toUpperCase() === currency
    );
    const currencyBookingIds = new Set(currencyBookings.map((booking) => booking.bookingId));
    const currencyInvoices = mappedInvoices.filter((invoice) => currencyBookingIds.has(invoice.bookingId));
    const draft = buildCurrencyStatementDraft({
      ownerId, periodStartMs, periodEndMs, currency,
      currencyBookings, currencyInvoices, ownershipAssignments, clock,
    });
    if (draft) pendingSnapshots.set(currency, draft);
  }
  return pendingSnapshots;
};

const resolveTargetStatementCurrencies = ({
  priorCurrencyScope, pendingSnapshots, sourceCurrencyCodes, priorByCurrency,
}) => {
  const targetCurrencyCodes = priorCurrencyScope || [...pendingSnapshots.keys()].sort(compareStrings);
  if (targetCurrencyCodes.length === 0) {
    throw new BadRequestException("No selected-period nights have an ownership share for this owner.");
  }
  const sourceCurrencySet = new Set(sourceCurrencyCodes);
  const missingCurrencySnapshots = targetCurrencyCodes.filter((currency) =>
    !priorByCurrency.has(currency) && !pendingSnapshots.has(currency) && !sourceCurrencySet.has(currency)
  );
  if (missingCurrencySnapshots.length > 0) {
    throw new BadRequestException("The original request is missing a saved snapshot for " +
      missingCurrencySnapshots.join(", ") + ", and its source records are no longer available.");
  }
  return targetCurrencyCodes;
};

const persistStatementDrafts = async ({
  targetCurrencyCodes, priorByCurrency, pendingSnapshots,
  snapshotRepository, hostId, idempotencyKey, propertyIds,
}) => {
  const snapshots = [];
  for (const currency of targetCurrencyCodes) {
    if (priorByCurrency.has(currency)) {
      snapshots.push(priorByCurrency.get(currency));
      continue;
    }
    const pending = pendingSnapshots.get(currency);
    if (!pending) {
      throw new BadRequestException("No statement lines are available for " + currency + " in the selected reporting period.");
    }
    const saved = await snapshotRepository.createSnapshot({
      hostId,
      idempotencyKey: idempotencyKey + ":" + currency,
      propertyIds,
      warnings: pending.warnings,
      snapshot: { ...pending.snapshot, currencyScope: targetCurrencyCodes },
    });
    snapshots.push(saved);
  }
  return { snapshots, created: snapshots.some((snapshot) => snapshot.created) };
};

export class Service {
  constructor({
    repository = new Repository(),
    snapshotRepository = new OwnerStatementSnapshotRepository(),
    clock = Date.now,
  } = {}) {
    this.repository = repository;
    this.snapshotRepository = snapshotRepository;
    this.clock = clock;
  }

  today() {
    return Math.floor(this.clock() / DAY_MS) * DAY_MS;
  }

  async propertyTitles(hostId, assignments) {
    if (assignments.length === 0) {
      return new Map();
    }
    const propertyIds = [...new Set(assignments.map((assignment) => assignment.property_id))];
    const properties = await this.repository.findPropertyTitlesByIds(propertyIds, hostId);
    return new Map(properties.map(({ id, title }) => [id, title]));
  }

  async listOwners(hostId) {
    const [owners, assignments] = await Promise.all([
      this.repository.findOwnersByHost(hostId),
      this.repository.findAssignmentsByHost(hostId, this.today()),
    ]);
    const titles = await this.propertyTitles(hostId, assignments);
    const propertiesByOwner = groupPropertiesByOwner(assignments, titles);
    return owners.map((owner) => ({ ...owner, properties: propertiesByOwner.get(owner.id) ?? [] }));
  }

  async getOwner(hostId, id) {
    const ownerId = assertOwnerId(id);
    const owner = await this.repository.findOwnerByIdAndHost(ownerId, hostId);
    if (!owner) {
      throw new NotFoundException(OWNER_NOT_FOUND_MESSAGE);
    }
    const assignments = await this.repository.findAssignmentsByOwnerAndHost(ownerId, hostId, this.today());
    const titles = await this.propertyTitles(hostId, assignments);
    return { ...owner, properties: assignments.map(toProperty(titles)) };
  }

  async getFinancialSourceData(hostId, query) {
    const { ownerId, periodStartMs, periodEndMs, limit, offset } = validateFinancialDataQuery(query);
    const owner = await this.repository.findOwnerByIdAndHost(ownerId, hostId);
    if (!owner) {
      throw new NotFoundException(OWNER_NOT_FOUND_MESSAGE);
    }

    const ownershipAssignments = await this.repository.findAssignmentsByOwnerAndHostForPeriod(
      ownerId,
      hostId,
      periodStartMs,
      periodEndMs
    );
    const propertyIds = [...new Set(ownershipAssignments.map((assignment) => assignment.property_id))];
    const [sourceRows, propertyTitles] = await Promise.all([
      propertyIds.length === 0
        ? Promise.resolve([])
        : this.repository.findBookingFinancialCandidates({
            hostId,
            propertyIds,
            periodStartMs,
            periodEndMs,
            limit,
            offset,
          }),
      this.propertyTitles(hostId, ownershipAssignments).catch((error) => {
        console.error("Owner statement property-title lookup failed.", error);
        return new Map();
      }),
    ]);
    const hasMore = sourceRows.length > limit;
    const bookingCandidates = sourceRows.slice(0, limit);
    const bookingIds = bookingCandidates.map((booking) => booking.id);
    const invoiceSnapshots =
      bookingIds.length === 0 ? [] : await this.repository.findInvoiceFinancialSnapshots(bookingIds, hostId);
    const missingCurrencyBookingIds = bookingCandidates
      .filter((booking) => !resolveBookingCurrency(booking))
      .map((booking) => booking.id);
    const missingChannexCurrencyBookingIds = bookingCandidates
      .filter((booking) => isChannexBooking(booking) && !resolveBookingCurrency(booking))
      .map((booking) => booking.id);
    const missingMinorUnitAmountBookingIds = bookingCandidates
      .filter((booking) => booking.total_price_minor === null || booking.total_price_minor === undefined)
      .map((booking) => booking.id);

    const mappedBookingCandidates = bookingCandidates.map((booking) => ({
      bookingId: booking.id,
      propertyId: booking.property_id,
      propertyTitle: propertyTitles.get(booking.property_id) ?? null,
      bookingType: booking.bookingtype,
      bookingSource: booking.booking_source,
      status: booking.status,
      createdAtMs: Number(booking.createdat),
      arrivalDateMs: booking.arrivaldate,
      departureDateMs: booking.departuredate,
      checkedOutAtMs: booking.checked_out_at,
      cancelledAtMs: booking.cancelled_at,
      rawTotalPrice: booking.total_price,
      rawTotalPriceMinor: booking.total_price_minor,
      currency: resolveBookingCurrency(booking),
      paymentReference: booking.paymentid || null,
      rawRefundRequestedAmount: booking.refund_requested_amount,
      rawRefundedAmount: booking.refunded_amount,
      stripeRefundId: booking.stripe_refund_id,
      refundStatus: booking.refund_status,
    }));
    const mappedInvoiceSnapshots = invoiceSnapshots.map((invoice) => ({
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoice_number,
      bookingId: invoice.booking_id,
      propertyId: invoice.property_id,
      propertyTitle: propertyTitles.get(invoice.property_id) ?? null,
      arrivalDateMs: invoice.arrival_date,
      departureDateMs: invoice.departure_date,
      currency: invoice.currency || null,
      ratePerNightMinor: invoice.rate_per_night_minor,
      grossAmount: invoice.gross_amount,
      grossAmountMinor: invoice.gross_amount_minor,
      commissionAmount: invoice.commission_amount,
      commissionAmountMinor: invoice.commission_amount_minor,
      netAmount: invoice.net_amount,
      netAmountMinor: invoice.net_amount_minor,
      status: invoice.status,
      createdAtMs: invoice.created_at,
    }));
    const sourceReadiness = assessOwnerStatementSourceReadiness({
      bookingCandidates: mappedBookingCandidates,
      invoiceSnapshots: mappedInvoiceSnapshots,
    });

    return {
      owner: {
        id: owner.id,
        owner_type: owner.owner_type,
        status: owner.status,
      },
      reportingWindow: {
        startInclusiveMs: periodStartMs,
        endExclusiveMs: periodEndMs,
      },
      candidateSelection: {
        policy: "unresolved",
        includedWhen: [
          "The booking stay overlaps the requested window.",
          "The booking was created inside the requested window.",
        ],
        note: "This union is for source-data discovery only. It is not a decision about revenue attribution.",
      },
      ownershipAssignments: ownershipAssignments.map((assignment) => ({
        ownerId: assignment.owner_id,
        propertyId: assignment.property_id,
        propertyTitle: propertyTitles.get(assignment.property_id) ?? null,
        ownershipBasisPoints: assignment.ownership_basis_points,
        effectiveFromMs: assignment.effective_from,
        effectiveToMs: assignment.effective_to,
      })),
      bookingCandidates: mappedBookingCandidates,
      invoiceSnapshots: mappedInvoiceSnapshots,
      pagination: {
        limit,
        offset,
        returned: bookingCandidates.length,
        hasMore,
        nextOffset: hasMore ? offset + limit : null,
      },
      dataQuality: {
        missingCurrencyBookingIds,
        missingChannexCurrencyBookingIds,
        missingMinorUnitAmountBookingIds,
        sourceReadiness,
        limitationCodes: OWNER_STATEMENT_SOURCE_LIMITATIONS.map(({ code }) => code),
        limitations: OWNER_STATEMENT_SOURCE_LIMITATIONS.map(({ message }) => message),
      },
    };
  }


  async listOwnerStatementDrafts(hostId, query = {}) {
    const limit = query.limit === undefined ? 100 : Number(query.limit);
    const offset = query.offset === undefined ? 0 : Number(query.offset);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) {
      throw new BadRequestException("limit must be between 1 and 500.");
    }
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000) {
      throw new BadRequestException("offset must be between 0 and 1000000.");
    }
    return await this.snapshotRepository.listSnapshotsByHost({ hostId, limit, offset });
  }

  async getOwnerStatementDraft(hostId, snapshotId) {
    const snapshot = await this.snapshotRepository.findSnapshotById({ snapshotId, hostId });
    if (!snapshot) throw new NotFoundException("Owner statement not found.");
    return snapshot;
  }

  async createOwnerStatementDraft(hostId, body) {
    const request = validateStatementDraftRequest(body);
    const {
      ownerId, periodStartMs, periodEndMs, requestedPropertyIds, idempotencyKey,
    } = request;
    const owner = await this.repository.findOwnerByIdAndHost(ownerId, hostId);
    if (!owner) throw new NotFoundException(OWNER_NOT_FOUND_MESSAGE);

    const ownerAssignments = await this.repository.findAssignmentsByOwnerAndHostForPeriod(
      ownerId, hostId, periodStartMs, periodEndMs
    );
    const { propertyIds } = resolveStatementPropertyScope(ownerAssignments, requestedPropertyIds);
    const prior = await loadPriorStatementDrafts({
      snapshotRepository: this.snapshotRepository,
      hostId, idempotencyKey, ownerId, periodStartMs, periodEndMs, propertyIds,
    });
    if (prior.completeResult) return prior.completeResult;

    const sources = await fetchStatementSourceRecords({
      repository: this.repository, hostId, propertyIds, periodStartMs, periodEndMs,
    });
    const eligibility = selectEligibleStatementBookings({
      ownerId,
      mappedBookings: sources.mappedBookings,
      mappedInvoices: sources.mappedInvoices,
      ownershipAssignments: sources.ownershipAssignments,
      periodStartMs,
      periodEndMs,
      priorSnapshots: prior.priorSnapshots,
    });
    const pendingSnapshots = buildPendingStatementDrafts({
      ownerId, periodStartMs, periodEndMs,
      sourceCurrencyCodes: eligibility.sourceCurrencyCodes,
      eligibleBookings: eligibility.eligibleBookings,
      invoicesByBooking: eligibility.invoicesByBooking,
      mappedInvoices: sources.mappedInvoices,
      ownershipAssignments: sources.ownershipAssignments,
      priorByCurrency: prior.priorByCurrency,
      clock: this.clock,
    });
    const targetCurrencyCodes = resolveTargetStatementCurrencies({
      priorCurrencyScope: prior.priorCurrencyScope,
      pendingSnapshots,
      sourceCurrencyCodes: eligibility.sourceCurrencyCodes,
      priorByCurrency: prior.priorByCurrency,
    });
    return await persistStatementDrafts({
      targetCurrencyCodes,
      priorByCurrency: prior.priorByCurrency,
      pendingSnapshots,
      snapshotRepository: this.snapshotRepository,
      hostId, idempotencyKey, propertyIds,
    });
  }

  async createOwner(hostId, body) {
    const fields = validateCreateOwner(body);
    const now = this.clock();
    const saved = await this.repository.createOwner({
      ...fields,
      host_id: hostId,
      owner_user_id: null,
      created_at: now,
      updated_at: now,
    });
    return { ...saved, properties: [] };
  }

  async updateOwner(hostId, id, body) {
    const ownerId = assertOwnerId(id);
    const owner = await this.repository.findOwnerByIdAndHost(ownerId, hostId);
    if (!owner) {
      throw new NotFoundException(OWNER_NOT_FOUND_MESSAGE);
    }
    const changes = validatePatchOwner(body, owner);
    const affected = await this.repository.updateOwner(ownerId, hostId, { ...changes, updated_at: this.clock() });
    if (affected === 0) {
      throw new NotFoundException(OWNER_NOT_FOUND_MESSAGE);
    }
    return await this.getOwner(hostId, ownerId);
  }

  async archiveOwner(hostId, id) {
    const ownerId = assertOwnerId(id);
    await this.repository.archiveOwner({ ownerId, hostId, today: this.today(), now: this.clock(), assertArchivable });
    return await this.getOwner(hostId, ownerId);
  }

  async setShares(hostId, body) {
    const today = this.today();
    const { propertyId, effectiveFrom, shares } = validateSetShares(body, today);
    const now = this.clock();
    const ownerIds = shares.map((share) => share.owner_id);
    const rows = shares.map(({ owner_id, ownership_basis_points }) => ({
      owner_id,
      property_id: propertyId,
      host_id: hostId,
      ownership_basis_points,
      effective_from: effectiveFrom,
      effective_to: null,
      created_at: now,
      updated_at: now,
    }));
    const { property, rows: savedRows } = await this.repository.replacePropertyShares({
      hostId,
      propertyId,
      effectiveFrom,
      today,
      now,
      ownerIds,
      rows,
      assertWritable: sharesWritableCheck(ownerIds),
    });
    return {
      property_id: propertyId,
      property_title: property.title,
      as_of: today,
      current: savedRows.filter(isCurrentOn(today)).map(toShare),
      upcoming: savedRows.filter((row) => row.effective_from > today).map(toShare),
    };
  }
}
