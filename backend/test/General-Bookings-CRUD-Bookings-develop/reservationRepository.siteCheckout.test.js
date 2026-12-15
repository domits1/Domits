jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const Database = require("database").default;
const ReservationRepository =
  require("../../functions/General-Bookings-CRUD-Bookings-develop/data/reservationRepository.js").default;

const chain = (methods, terminal) => {
  const builder = {};
  methods.forEach((method) => {
    builder[method] = jest.fn(() => builder);
  });
  Object.assign(builder, terminal);
  return builder;
};

const updateBuilder = (affected) =>
  chain(["update", "set", "where", "andWhere"], { execute: jest.fn(async () => ({ affected })) });
const insertBuilder = () => chain(["insert", "into", "values", "orIgnore"], { execute: jest.fn(async () => ({})) });

const transactionWith = (manager) => {
  const transaction = jest.fn(async (work) => work(manager));
  Database.getInstance.mockResolvedValue({ transaction });
  return transaction;
};

const PAID = { bookingId: "booking-1", sessionId: "cs_test_1", paymentIntentId: "pi_1" };
const CHANGE = { domitsPropertyId: "property-1", dateFrom: "2027-05-10", dateTo: "2027-05-16" };

describe("ReservationRepository website checkout writes", () => {
  afterEach(() => jest.clearAllMocks());

  test("lists only website bookings waiting for a Checkout session, oldest first, up to the limit", async () => {
    const select = chain(["select", "where", "andWhere", "orderBy"], {
      take: jest.fn(),
      getMany: jest.fn(async () => []),
    });
    select.take.mockReturnValue(select);
    Database.getInstance.mockResolvedValue({
      getRepository: jest.fn(() => ({ createQueryBuilder: jest.fn(() => select) })),
    });

    await new ReservationRepository().listOpenSiteCheckouts(25);

    expect(select.where).toHaveBeenCalledWith("booking.status = :status", { status: "Awaiting Payment" });
    expect(select.andWhere).toHaveBeenCalledWith("booking.booking_source = :source", { source: "STANDALONE_SITE" });
    expect(select.andWhere).toHaveBeenCalledWith("booking.paymentid LIKE :sessionPrefix", { sessionPrefix: "cs\\_%" });
    expect(select.orderBy).toHaveBeenCalledWith("booking.createdat", "ASC");
    expect(select.take).toHaveBeenCalledWith(25);
  });

  test("marks Paid only while the booking still waits for this session, and then writes the paid event", async () => {
    const update = updateBuilder(1);
    const insert = insertBuilder();
    transactionWith({ createQueryBuilder: jest.fn().mockReturnValueOnce(update).mockReturnValueOnce(insert) });

    const result = await new ReservationRepository().markSiteCheckoutPaid(PAID);

    expect(result).toBe(true);
    expect(update.set).toHaveBeenCalledWith({ status: "Paid", paymentid: "pi_1" });
    expect(update.where).toHaveBeenCalledWith("id = :id", { id: "booking-1" });
    expect(update.andWhere).toHaveBeenCalledWith("status = :awaiting", { awaiting: "Awaiting Payment" });
    expect(update.andWhere).toHaveBeenCalledWith("paymentid = :sessionId", { sessionId: "cs_test_1" });
    expect(insert.values).toHaveBeenCalledWith(
      expect.objectContaining({ bookingId: "booking-1", eventType: "BOOKING_PAID" })
    );
    expect(insert.orIgnore).toHaveBeenCalled();
  });

  test("writes nothing more when another run already marked the booking", async () => {
    const update = updateBuilder(0);
    const createQueryBuilder = jest.fn().mockReturnValueOnce(update);
    transactionWith({ createQueryBuilder });

    const result = await new ReservationRepository().markSiteCheckoutPaid(PAID);

    expect(result).toBe(false);
    expect(createQueryBuilder).toHaveBeenCalledTimes(1);
  });

  test("marks Failed only while the booking still waits for this session, and then opens the nights again", async () => {
    const update = updateBuilder(1);
    const manager = { createQueryBuilder: jest.fn(() => update) };
    transactionWith(manager);
    const ariChangeFanout = { enqueueAriChange: jest.fn(async () => undefined) };

    const result = await new ReservationRepository({ ariChangeFanout }).failSiteCheckout({
      bookingId: "booking-1",
      sessionId: "cs_test_1",
      channexChange: CHANGE,
    });

    expect(result).toBe(true);
    expect(update.set).toHaveBeenCalledWith({ status: "Failed" });
    expect(update.andWhere).toHaveBeenCalledWith("status = :awaiting", { awaiting: "Awaiting Payment" });
    expect(update.andWhere).toHaveBeenCalledWith("paymentid = :sessionId", { sessionId: "cs_test_1" });
    expect(ariChangeFanout.enqueueAriChange).toHaveBeenCalledWith(manager, CHANGE);
  });

  test("opens no nights when the booking was already paid or failed by another run", async () => {
    transactionWith({ createQueryBuilder: jest.fn(() => updateBuilder(0)) });
    const ariChangeFanout = { enqueueAriChange: jest.fn(async () => undefined) };

    const result = await new ReservationRepository({ ariChangeFanout }).failSiteCheckout({
      bookingId: "booking-1",
      sessionId: "cs_test_1",
      channexChange: CHANGE,
    });

    expect(result).toBe(false);
    expect(ariChangeFanout.enqueueAriChange).not.toHaveBeenCalled();
  });

  test("rolls the payment back when the paid event can not be written", async () => {
    const insert = insertBuilder();
    insert.execute.mockRejectedValue(new Error("write failed"));
    transactionWith({
      createQueryBuilder: jest.fn().mockReturnValueOnce(updateBuilder(1)).mockReturnValueOnce(insert),
    });

    await expect(new ReservationRepository().markSiteCheckoutPaid(PAID)).rejects.toThrow("write failed");
  });

  test("rolls the failure back when the channel change can not be written", async () => {
    transactionWith({ createQueryBuilder: jest.fn(() => updateBuilder(1)) });
    const ariChangeFanout = { enqueueAriChange: jest.fn(async () => Promise.reject(new Error("outbox down"))) };

    await expect(
      new ReservationRepository({ ariChangeFanout }).failSiteCheckout({
        bookingId: "booking-1",
        sessionId: "cs_test_1",
        channexChange: CHANGE,
      })
    ).rejects.toThrow("outbox down");
  });

  test("stores the session and the fixed commission in the same write that accepts the request", async () => {
    const select = chain(["setLock", "where", "andWhere"], {
      getMany: jest.fn(async () => [{ id: "booking-1", status: "Inquiry", arrivaldate: 1000, departuredate: 2000 }]),
    });
    const update = updateBuilder(1);
    transactionWith({
      getRepository: jest.fn(() => ({ createQueryBuilder: jest.fn(() => select) })),
      createQueryBuilder: jest.fn(() => update),
    });
    const accepted = { paymentid: "cs_test_1", commission_rate: "0.0490", commission_amount_cents: "11760" };

    await new ReservationRepository({
      ariChangeFanout: { enqueueAriChange: jest.fn() },
    }).acceptInquiryWithOverlapDecline({
      bookingId: "booking-1",
      propertyId: "property-1",
      arrivalDateMs: 1000,
      departureDateMs: 2000,
      acceptedValues: accepted,
    });

    expect(update.set).toHaveBeenCalledWith({
      ...accepted,
      status: "Awaiting Payment",
      awaiting_payment_since: expect.any(Number),
    });
  });

  test("declines a request only while it is still a request", async () => {
    const update = updateBuilder(0);
    Database.getInstance.mockResolvedValue({
      getRepository: jest.fn(() => ({ createQueryBuilder: jest.fn(() => update) })),
    });

    await expect(new ReservationRepository().declineInquiryIfOpen("booking-1")).resolves.toBe(false);
    expect(update.set).toHaveBeenCalledWith({ status: "Declined" });
    expect(update.andWhere).toHaveBeenCalledWith("status = :inquiry", { inquiry: "Inquiry" });
  });

  test("refuses a website accept when the request's dates changed after they were read", async () => {
    const select = chain(["setLock", "where", "andWhere"], {
      getMany: jest.fn(async () => [{ id: "booking-1", status: "Inquiry", arrivaldate: 1500, departuredate: 2000 }]),
    });
    const update = updateBuilder(1);
    transactionWith({
      getRepository: jest.fn(() => ({ createQueryBuilder: jest.fn(() => select) })),
      createQueryBuilder: jest.fn(() => update),
    });

    const result = await new ReservationRepository({
      ariChangeFanout: { enqueueAriChange: jest.fn() },
    }).acceptInquiryWithOverlapDecline({
      bookingId: "booking-1",
      propertyId: "property-1",
      arrivalDateMs: 1000,
      departureDateMs: 2000,
      refuseChangedStay: true,
    });

    expect(result).toEqual({ accepted: false, declinedCount: 0, reason: "STAY_CHANGED" });
    expect(update.set).not.toHaveBeenCalled();
  });
});
