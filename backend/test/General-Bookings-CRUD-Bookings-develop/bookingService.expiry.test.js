jest.mock("@aws-sdk/client-lambda", () => ({
  LambdaClient: jest.fn().mockImplementation(() => ({ send: jest.fn() })),
  InvokeCommand: jest.fn().mockImplementation((input) => input),
}));

const BookingService = require("../../functions/General-Bookings-CRUD-Bookings-develop/business/bookingService.js").default;

const NOW = Date.parse("2026-06-10T12:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;

const overdueBooking = (overrides = {}) => ({
  id: "booking-1",
  property_id: "domits-property-1",
  arrivaldate: Date.parse("2026-07-01T00:00:00.000Z"),
  departuredate: Date.parse("2026-07-03T00:00:00.000Z"),
  paymentid: "pi_1",
  status: "Awaiting Payment",
  ...overrides,
});

const buildService = ({ bookings = [overdueBooking()], paymentStatus = "requires_payment_method" } = {}) => {
  const reservationRepository = {
    findOverdueAwaitingPaymentBookings: jest.fn().mockResolvedValue(bookings),
    expireAwaitingPaymentBooking: jest.fn().mockResolvedValue(true),
  };
  const stripeRepository = {
    getPaymentIntentByPaymentId: jest.fn().mockResolvedValue({ status: paymentStatus }),
    cancelPaymentIntent: jest.fn().mockResolvedValue({ status: "canceled" }),
  };
  const priceLabsBookingNotifier = { notifyBookingChange: jest.fn().mockResolvedValue(undefined) };
  const service = new BookingService({
    reservationRepository,
    stripeRepository,
    priceLabsBookingNotifier,
    cognitoRepository: {},
    propertyRepository: {},
    authManager: {},
  });
  return { service, reservationRepository, stripeRepository, priceLabsBookingNotifier };
};

describe("expiring bookings that were not paid in time", () => {
  test("looks for bookings that waited for payment for 24 hours or more", async () => {
    const { service, reservationRepository } = buildService({ bookings: [] });

    await service.expireOverdueBookings(NOW);

    expect(reservationRepository.findOverdueAwaitingPaymentBookings).toHaveBeenCalledWith(NOW - DAY_MS, {
      limit: 100,
      after: null,
    });
  });

  test("reads the next page after a full one, so bookings that stay are not read again and again", async () => {
    const fullPage = Array.from({ length: 100 }, (_, index) =>
      overdueBooking({ id: `booking-${index}`, createdat: index })
    );
    const { service, reservationRepository } = buildService();
    reservationRepository.findOverdueAwaitingPaymentBookings
      .mockResolvedValueOnce(fullPage)
      .mockResolvedValueOnce([overdueBooking({ id: "booking-100", createdat: 100 })]);

    const result = await service.expireOverdueBookings(NOW);

    expect(reservationRepository.findOverdueAwaitingPaymentBookings).toHaveBeenCalledTimes(2);
    expect(reservationRepository.findOverdueAwaitingPaymentBookings).toHaveBeenLastCalledWith(NOW - DAY_MS, {
      limit: 100,
      after: { createdat: 99, id: "booking-99" },
    });
    expect(result.expired).toBe(101);
  });

  test("tells PriceLabs about an expired booking, so it sees the freed nights straight away", async () => {
    const { service, priceLabsBookingNotifier } = buildService({ bookings: [overdueBooking({ hostid: "host-1" })] });

    await service.expireOverdueBookings(NOW);

    expect(priceLabsBookingNotifier.notifyBookingChange).toHaveBeenCalledWith("host-1", "booking_cancelled");
  });

  test("does not tell PriceLabs about a booking that was left", async () => {
    const { service, priceLabsBookingNotifier } = buildService({ paymentStatus: "processing" });

    await service.expireOverdueBookings(NOW);

    expect(priceLabsBookingNotifier.notifyBookingChange).not.toHaveBeenCalled();
  });

  test("cancels the open payment, then expires the booking and frees its nights", async () => {
    const { service, reservationRepository, stripeRepository } = buildService();

    const result = await service.expireOverdueBookings(NOW);

    expect(stripeRepository.cancelPaymentIntent).toHaveBeenCalledWith("pi_1");
    expect(reservationRepository.expireAwaitingPaymentBooking).toHaveBeenCalledWith("booking-1", "pi_1", [
      {
        domitsPropertyId: "domits-property-1",
        changeTypes: ["availability"],
        dateFrom: "2026-07-01",
        dateTo: "2026-07-02",
        source: "BOOKING",
      },
    ]);
    expect(stripeRepository.cancelPaymentIntent.mock.invocationCallOrder[0]).toBeLessThan(
      reservationRepository.expireAwaitingPaymentBooking.mock.invocationCallOrder[0]
    );
    expect(result).toEqual({ expired: 1, skipped: 0, failed: 0 });
  });

  test.each(["succeeded", "processing"])("leaves a booking whose payment is %s", async (paymentStatus) => {
    const { service, reservationRepository, stripeRepository } = buildService({ paymentStatus });

    const result = await service.expireOverdueBookings(NOW);

    expect(stripeRepository.cancelPaymentIntent).not.toHaveBeenCalled();
    expect(reservationRepository.expireAwaitingPaymentBooking).not.toHaveBeenCalled();
    expect(result).toEqual({ expired: 0, skipped: 1, failed: 0 });
  });

  test("does not cancel a payment that Stripe already cancelled", async () => {
    const { service, reservationRepository, stripeRepository } = buildService({ paymentStatus: "canceled" });

    await service.expireOverdueBookings(NOW);

    expect(stripeRepository.cancelPaymentIntent).not.toHaveBeenCalled();
    expect(reservationRepository.expireAwaitingPaymentBooking).toHaveBeenCalled();
  });

  test("expires a booking that never got a Stripe payment without calling Stripe", async () => {
    const { service, reservationRepository, stripeRepository } = buildService({
      bookings: [overdueBooking({ paymentid: "FAILED: " })],
    });

    await service.expireOverdueBookings(NOW);

    expect(stripeRepository.getPaymentIntentByPaymentId).not.toHaveBeenCalled();
    expect(reservationRepository.expireAwaitingPaymentBooking).toHaveBeenCalledWith("booking-1", "FAILED: ", expect.any(Array));
  });

  test("keeps the booking when the payment could not be cancelled, and goes on with the next one", async () => {
    const { service, reservationRepository, stripeRepository } = buildService({
      bookings: [overdueBooking(), overdueBooking({ id: "booking-2", paymentid: "pi_2" })],
    });
    stripeRepository.cancelPaymentIntent.mockRejectedValueOnce(new Error("payment_intent_unexpected_state"));
    jest.spyOn(console, "error").mockImplementation(() => {});

    const result = await service.expireOverdueBookings(NOW);

    expect(reservationRepository.expireAwaitingPaymentBooking).toHaveBeenCalledTimes(1);
    expect(reservationRepository.expireAwaitingPaymentBooking).toHaveBeenCalledWith("booking-2", "pi_2", expect.any(Array));
    expect(result).toEqual({ expired: 1, skipped: 0, failed: 1 });
  });

  test("counts a booking whose status or payment changed in the meantime as skipped", async () => {
    const { service, reservationRepository } = buildService();
    reservationRepository.expireAwaitingPaymentBooking.mockResolvedValue(false);

    const result = await service.expireOverdueBookings(NOW);

    expect(result).toEqual({ expired: 0, skipped: 1, failed: 0 });
  });
});

describe("a payment that succeeds after the booking expired", () => {
  test("does not mark the expired booking paid", async () => {
    const reservationRepository = {
      getBookingByPaymentId: jest.fn().mockResolvedValue({ id: "booking-1", status: "Expired", hostid: "host-1" }),
      markBookingPaidWithOutbox: jest.fn(),
    };
    const stripeRepository = { getPaymentIntentByPaymentId: jest.fn().mockResolvedValue({ status: "succeeded" }) };
    const service = new BookingService({
      reservationRepository,
      stripeRepository,
      cognitoRepository: {},
      propertyRepository: {},
      authManager: {},
    });
    jest.spyOn(console, "error").mockImplementation(() => {});

    const result = await service.confirmPayment("pi_new");

    expect(reservationRepository.markBookingPaidWithOutbox).not.toHaveBeenCalled();
    expect(result).toEqual(expect.objectContaining({ paymentConfirmed: false, newlyPaid: false }));
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("needs a refund"), {
      bookingId: "booking-1",
      paymentId: "pi_new",
    });
  });
});
