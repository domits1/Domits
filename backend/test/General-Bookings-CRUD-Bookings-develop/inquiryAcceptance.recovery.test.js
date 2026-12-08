const ReservationController = require("../../functions/General-Bookings-CRUD-Bookings-develop/controller/reservationController.js").default;
const ConflictException = require("../../functions/General-Bookings-CRUD-Bookings-develop/util/exception/ConflictException.js").default;

describe("Inquiry acceptance payment recovery", () => {
  const preparedAcceptance = {
    bookingId: "booking-1",
    hostId: "host-1",
    propertyId: "property-1",
    dates: { arrivalDate: 1790899200000, departureDate: 1791072000000 },
    paymentId: "pi_leftover",
    commission: {
      rate: 0.049,
      rateBasisPoints: 490,
      commissionAmountCents: 3724,
      annualRevenueCents: 76000,
      year: 2026,
      commissionableAccommodationCents: 76000,
    },
  };

  test("reuses a saved PaymentIntent before completing acceptance", async () => {
    const bookingService = {
      prepareInquiryAcceptance: jest.fn().mockResolvedValue(preparedAcceptance),
      completeInquiryAcceptance: jest.fn().mockResolvedValue({
        bookingId: "booking-1",
        status: "Awaiting Payment",
        hostId: "host-1",
        propertyId: "property-1",
        dates: preparedAcceptance.dates,
        commission: preparedAcceptance.commission,
        declinedCount: 0,
      }),
    };
    const paymentService = {
      create: jest.fn().mockResolvedValue({
        stripePaymentId: "pi_leftover",
        stripeClientSecret: "secret_leftover",
      }),
      cancel: jest.fn(),
    };
    const controller = new ReservationController({ bookingService, paymentService });

    const response = await controller.acceptInquiry("booking-1", "Bearer host-token");

    expect(paymentService.create).toHaveBeenCalledWith(
      "host-1",
      "booking-1",
      "property-1",
      preparedAcceptance.dates,
      {
        existingPaymentId: "pi_leftover",
        commission: preparedAcceptance.commission,
      }
    );
    expect(paymentService.create.mock.invocationCallOrder[0]).toBeLessThan(
      bookingService.completeInquiryAcceptance.mock.invocationCallOrder[0]
    );
    expect(response.statusCode).toBe(200);
    expect(response.response).toEqual({
      bookingId: "booking-1",
      status: "Awaiting Payment",
      hostId: "host-1",
      propertyId: "property-1",
      dates: preparedAcceptance.dates,
      declinedCount: 0,
      stripeClientSecret: "secret_leftover",
    });
  });

  test("does not cancel a reused PaymentIntent when another acceptance wins", async () => {
    const bookingService = {
      prepareInquiryAcceptance: jest.fn().mockResolvedValue(preparedAcceptance),
      completeInquiryAcceptance: jest.fn().mockRejectedValue(new ConflictException("This inquiry has already been processed.")),
    };
    const paymentService = {
      create: jest.fn().mockResolvedValue({
        stripePaymentId: "pi_leftover",
        stripeClientSecret: "secret_leftover",
      }),
      cancel: jest.fn(),
    };
    const controller = new ReservationController({ bookingService, paymentService });

    await expect(controller.acceptInquiry("booking-1", "Bearer host-token")).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(paymentService.cancel).not.toHaveBeenCalled();
  });

  test("cancels the prepared PaymentIntent when the acceptance transaction loses a race", async () => {
    const bookingService = {
      prepareInquiryAcceptance: jest.fn().mockResolvedValue(preparedAcceptance),
      completeInquiryAcceptance: jest.fn().mockRejectedValue(new ConflictException("This inquiry has already been processed.")),
    };
    const paymentService = {
      create: jest.fn().mockResolvedValue({
        stripePaymentId: "pi_created",
        stripeClientSecret: "secret_created",
      }),
      cancel: jest.fn().mockResolvedValue(undefined),
    };
    const controller = new ReservationController({ bookingService, paymentService });

    await expect(controller.acceptInquiry("booking-1", "Bearer host-token")).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(paymentService.cancel).toHaveBeenCalledWith("pi_created", "booking-1");
  });
});
