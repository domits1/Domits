jest.mock("database", () => ({ __esModule: true, default: { getInstance: jest.fn() } }));

const Database = require("database").default;
const ReservationRepository = require("../../functions/General-Bookings-CRUD-Bookings-develop/data/reservationRepository.js").default;

const NOW = 1792281600000;

const createChain = (result) => {
  const chain = {};
  ["update", "set", "where", "andWhere", "insert", "into", "values", "orderBy", "addOrderBy", "limit"].forEach((method) => {
    chain[method] = jest.fn(() => chain);
  });
  chain.execute = jest.fn(async () => result);
  chain.getMany = jest.fn(async () => result);
  return chain;
};

const mockCreateClient = (insert) => {
  const read = createChain(null);
  ["select"].forEach((method) => {
    read[method] = jest.fn(() => read);
  });
  read.getOne = jest.fn(async () => ({ id: "booking-1" }));
  Database.getInstance.mockResolvedValue({
    createQueryBuilder: jest.fn(() => insert),
    getRepository: jest.fn(() => ({ createQueryBuilder: () => read })),
  });
};

const CREATE_REQUEST = {
  general: { arrivalDate: "2026-06-01", departureDate: "2026-06-03", guests: 2, guestName: "Guest" },
  identifiers: { property_Id: "property-1" },
};

describe("ReservationRepository booking expiry", () => {
  beforeEach(() => jest.spyOn(Date, "now").mockReturnValue(NOW));
  afterEach(() => jest.restoreAllMocks());

  test("a new booking that waits for payment records when the wait started", async () => {
    const insert = createChain({});
    mockCreateClient(insert);

    await new ReservationRepository({}).addBookingToTable(CREATE_REQUEST, "guest-1", "host-1", null);

    const values = insert.values.mock.calls[0][0];
    expect(values.status).toBe("Awaiting Payment");
    expect(values.awaiting_payment_since).toBe(values.createdat);
  });

  test("a new request does not start the payment wait", async () => {
    const insert = createChain({});
    mockCreateClient(insert);

    await new ReservationRepository({}).addBookingToTable(CREATE_REQUEST, "guest-1", "host-1", null, "Inquiry", "inquiry");

    expect(insert.values.mock.calls[0][0].awaiting_payment_since).toBeNull();
  });

  test("finds bookings that waited for payment since the cutoff, skipping manual late-payment bookings", async () => {
    const select = createChain([{ id: "booking-1" }]);
    Database.getInstance.mockResolvedValue({ getRepository: jest.fn(() => ({ createQueryBuilder: () => select })) });

    const rows = await new ReservationRepository({}).findOverdueAwaitingPaymentBookings(5000);

    expect(rows).toEqual([{ id: "booking-1" }]);
    expect(select.where).toHaveBeenCalledWith("booking.status = :status", { status: "Awaiting Payment" });
    expect(select.andWhere).toHaveBeenCalledWith("booking.latepayment = false");
    expect(select.andWhere).toHaveBeenCalledWith(
      "(booking.booking_source IS NULL OR booking.booking_source <> :site)",
      { site: "STANDALONE_SITE" }
    );
    expect(select.andWhere).toHaveBeenCalledWith(
      "COALESCE(booking.awaiting_payment_since, booking.createdat) <= :cutoffMs",
      { cutoffMs: 5000 }
    );
    expect(select.orderBy).toHaveBeenCalledWith("booking.createdat", "ASC");
    expect(select.addOrderBy).toHaveBeenCalledWith("booking.id", "ASC");
  });

  test("starts the next page after the last booking of the page before", async () => {
    const select = createChain([]);
    Database.getInstance.mockResolvedValue({ getRepository: jest.fn(() => ({ createQueryBuilder: () => select })) });

    await new ReservationRepository({}).findOverdueAwaitingPaymentBookings(5000, {
      limit: 100,
      after: { createdat: 1000, id: "booking-9" },
    });

    expect(select.andWhere).toHaveBeenCalledWith(
      "(booking.createdat > :afterCreatedAt OR (booking.createdat = :afterCreatedAt AND booking.id > :afterId))",
      { afterCreatedAt: 1000, afterId: "booking-9" }
    );
    expect(select.limit).toHaveBeenCalledWith(100);
  });

  test("expires a booking that still waits for payment and frees its nights in the same transaction", async () => {
    const update = createChain({ affected: 1 });
    const manager = { createQueryBuilder: jest.fn(() => update) };
    Database.getInstance.mockResolvedValue({ transaction: jest.fn(async (work) => work(manager)) });
    const ariChangeFanout = { enqueueAriChange: jest.fn() };
    const change = { domitsPropertyId: "property-1" };

    const expired = await new ReservationRepository({ ariChangeFanout }).expireAwaitingPaymentBooking("booking-1", "pi_1", [
      change,
    ]);

    expect(expired).toBe(true);
    expect(update.set).toHaveBeenCalledWith({ status: "Expired" });
    expect(update.where).toHaveBeenCalledWith("id = :id", { id: "booking-1" });
    expect(update.andWhere).toHaveBeenCalledWith("status = :status", { status: "Awaiting Payment" });
    expect(update.andWhere).toHaveBeenCalledWith("paymentid = :paymentId", { paymentId: "pi_1" });
    expect(ariChangeFanout.enqueueAriChange).toHaveBeenCalledWith(manager, change);
  });

  test("leaves a booking whose status or payment changed in the meantime and frees no nights", async () => {
    const update = createChain({ affected: 0 });
    const manager = { createQueryBuilder: jest.fn(() => update) };
    Database.getInstance.mockResolvedValue({ transaction: jest.fn(async (work) => work(manager)) });
    const ariChangeFanout = { enqueueAriChange: jest.fn() };

    const expired = await new ReservationRepository({ ariChangeFanout }).expireAwaitingPaymentBooking("booking-1", "pi_1", [
      { domitsPropertyId: "property-1" },
    ]);

    expect(expired).toBe(false);
    expect(ariChangeFanout.enqueueAriChange).not.toHaveBeenCalled();
  });
});
