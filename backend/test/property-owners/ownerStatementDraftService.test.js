jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const { Service } = require("../../functions/property-owners/business/service/service.js");
const { ConflictException } = require("../../functions/property-owners/util/exception/conflictException.js");

const OWNER_ID = "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";
const DAY_MS = 86400000;
const PERIOD_START = Date.UTC(2026, 0, 1);
const PERIOD_END = PERIOD_START + 2 * DAY_MS;
const CLOCK = () => Date.UTC(2026, 1, 1);

const makeAssignment = () => ({
  owner_id: OWNER_ID,
  property_id: "property-1",
  host_id: "host-1",
  ownership_basis_points: 10000,
  effective_from: PERIOD_START - DAY_MS,
  effective_to: null,
});

const makeBooking = (currency = "EUR", id = "booking-1") => ({
  id,
  property_id: "property-1",
  status: "Paid",
  bookingtype: "direct",
  currency,
  arrivaldate: PERIOD_START,
  departuredate: PERIOD_END,
  checked_out_at: PERIOD_END,
  cancelled_at: null,
  refund_requested_amount: "0",
  refunded_amount: "0",
  stripe_refund_id: null,
  refund_status: null,
});

const makeInvoice = (currency = "EUR", bookingId = "booking-1") => ({
  id: "invoice-" + bookingId,
  booking_id: bookingId,
  property_id: "property-1",
  arrival_date: PERIOD_START,
  departure_date: PERIOD_END,
  currency,
  gross_amount_minor: "20000",
  nights: 2,
  status: "finalized",
});

const makeRequest = (overrides = {}) => ({
  ownerId: OWNER_ID,
  propertyIds: ["property-1"],
  periodStartMs: PERIOD_START,
  periodEndMs: PERIOD_END,
  idempotencyKey: "statement-request-1",
  ...overrides,
});

const createDraftService = ({ currencies = ["EUR"], failCurrencyOnce = null } = {}) => {
  const assignments = [makeAssignment()];
  const bookings = currencies.map((currency, index) => makeBooking(currency, "booking-" + index));
  const invoices = currencies.map((currency, index) => makeInvoice(currency, "booking-" + index));
  const storedSnapshots = [];
  let failedCurrency = false;

  const repository = {
    findOwnerByIdAndHost: jest.fn(async () => ({ id: OWNER_ID, host_id: "host-1", status: "active" })),
    findAssignmentsByOwnerAndHostForPeriod: jest.fn(async () => assignments),
    findOwnershipAssignmentsByPropertiesForPeriod: jest.fn(async () => assignments),
    findBookingFinancialCandidates: jest.fn(async () => bookings),
    findInvoiceFinancialSnapshots: jest.fn(async () => invoices),
  };

  const snapshotRepository = {
    findSnapshotsByIdempotencyPrefix: jest.fn(async ({ hostId, idempotencyPrefix }) =>
      storedSnapshots
        .filter((snapshot) =>
          snapshot.hostId === hostId && snapshot.idempotencyKey.startsWith(idempotencyPrefix + ":")
        )
        .map((snapshot) => ({ ...snapshot, created: false }))
    ),
    createSnapshot: jest.fn(async (args) => {
      const currency = args.snapshot.currency;
      if (currency === failCurrencyOnce && !failedCurrency) {
        failedCurrency = true;
        throw new Error("Simulated snapshot persistence failure for " + currency + ".");
      }
      const saved = {
        id: "snapshot-" + currency,
        hostId: args.hostId,
        ownerId: args.snapshot.ownerId,
        propertyIds: args.propertyIds,
        period: args.snapshot.period,
        currency,
        idempotencyKey: args.idempotencyKey,
        snapshot: args.snapshot,
      };
      storedSnapshots.push(saved);
      return { ...saved, created: true };
    }),
  };

  return {
    service: new Service({ repository, snapshotRepository, clock: CLOCK }),
    repository,
    snapshotRepository,
    storedSnapshots,
  };
};

describe("Service.createOwnerStatementDraft", () => {
  test("creates a draft from completed bookings and finalized invoices", async () => {
    const { service, repository, snapshotRepository } = createDraftService();

    const result = await service.createOwnerStatementDraft("host-1", makeRequest());

    expect(result.created).toBe(true);
    expect(result.snapshots).toHaveLength(1);
    expect(result.snapshots[0]).toMatchObject({
      ownerId: OWNER_ID,
      hostId: "host-1",
      propertyIds: ["property-1"],
      period: { startMs: PERIOD_START, endMs: PERIOD_END },
      currency: "EUR",
      idempotencyKey: "statement-request-1:EUR",
    });
    expect(result.snapshots[0].snapshot.totals.incomeMinorUnits).toBe("20000");
    expect(repository.findBookingFinancialCandidates).toHaveBeenCalledWith({
      hostId: "host-1",
      propertyIds: ["property-1"],
      periodStartMs: PERIOD_START,
      periodEndMs: PERIOD_END,
      limit: 500,
      offset: 0,
    });
    expect(snapshotRepository.createSnapshot).toHaveBeenCalledTimes(1);
  });

  test("returns the existing snapshots when the same key and request are retried", async () => {
    const { service, snapshotRepository } = createDraftService();
    const first = await service.createOwnerStatementDraft("host-1", makeRequest());

    const retry = await service.createOwnerStatementDraft("host-1", makeRequest());

    expect(first.created).toBe(true);
    expect(retry).toMatchObject({ created: false, snapshots: [{ id: "snapshot-EUR" }] });
    expect(snapshotRepository.createSnapshot).toHaveBeenCalledTimes(1);
  });

  test("rejects reuse of the same key for a different reporting period", async () => {
    const { service } = createDraftService();
    await service.createOwnerStatementDraft("host-1", makeRequest());

    await expect(service.createOwnerStatementDraft("host-1", makeRequest({
      periodStartMs: PERIOD_START + DAY_MS,
    }))).rejects.toBeInstanceOf(ConflictException);
  });

  test("retries a partially saved multi-currency request without duplicating the first currency", async () => {
    const { service, snapshotRepository, storedSnapshots } = createDraftService({
      currencies: ["EUR", "USD"],
      failCurrencyOnce: "USD",
    });

    await expect(service.createOwnerStatementDraft("host-1", makeRequest()))
      .rejects.toThrow("Simulated snapshot persistence failure for USD.");
    expect(storedSnapshots.map((snapshot) => snapshot.currency)).toEqual(["EUR"]);

    const retry = await service.createOwnerStatementDraft("host-1", makeRequest());

    expect(retry.created).toBe(true);
    expect(retry.snapshots.map((snapshot) => snapshot.currency)).toEqual(["EUR", "USD"]);
    expect(storedSnapshots.map((snapshot) => snapshot.currency)).toEqual(["EUR", "USD"]);
    expect(snapshotRepository.createSnapshot.mock.calls.map(([args]) => args.snapshot.currency))
      .toEqual(["EUR", "USD", "USD"]);
  });
});
