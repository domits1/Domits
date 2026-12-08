const originalTestEnv = process.env.TEST;
const hadTestEnv = Object.hasOwn(process.env, "TEST");
process.env.TEST = "true";

const BookingService = require("../../functions/General-Bookings-CRUD-Bookings-develop/business/bookingService.js").default;
const PaymentService = require("../../functions/General-Bookings-CRUD-Bookings-develop/business/paymentService.js").default;
const ReservationController = require("../../functions/General-Bookings-CRUD-Bookings-develop/controller/reservationController.js").default;

describe("Inquiry payment setup recovery", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  afterAll(() => {
    if (hadTestEnv) {
      process.env.TEST = originalTestEnv;
    } else {
      delete process.env.TEST;
    }
  });

  test("only the guest can request a retry for an Awaiting Payment booking", async () => {
    const booking = {
      id: "booking-1",
      guestid: "guest-1",
      hostid: "host-1",
      property_id: "property-1",
      status: "Awaiting Payment",
      paymentid: "FAILED: ",
      arrivaldate: 1790899200000,
      departuredate: 1791072000000,
    };
    const reservationRepository = {
      getBookingById: jest.fn().mockResolvedValue({ response: booking }),
    };
    const authManager = {
      authenticateUser: jest.fn().mockResolvedValue({ sub: "guest-1" }),
    };
    const service = new BookingService({ reservationRepository, authManager });

    await expect(service.getPaymentRetryDetails("booking-1", "Bearer guest-token")).resolves.toEqual({
      bookingId: "booking-1",
      hostId: "host-1",
      propertyId: "property-1",
      dates: {
        arrivalDate: booking.arrivaldate,
        departureDate: booking.departuredate,
      },
      paymentId: null,
    });

    authManager.authenticateUser.mockResolvedValue({ sub: "another-guest" });
    await expect(service.getPaymentRetryDetails("booking-1", "Bearer other-token")).rejects.toThrow(
      "Only the guest of this booking may retry payment setup."
    );
  });

  test("rejects retry when the booking is no longer Awaiting Payment", async () => {
    const service = new BookingService({
      reservationRepository: {
        getBookingById: jest.fn().mockResolvedValue({
          response: {
            id: "booking-1",
            guestid: "guest-1",
            status: "Paid",
          },
        }),
      },
      authManager: {
        authenticateUser: jest.fn().mockResolvedValue({ sub: "guest-1" }),
      },
    });

    await expect(service.getPaymentRetryDetails("booking-1", "Bearer guest-token")).rejects.toThrow(
      "Payment setup can only be retried for bookings awaiting payment."
    );
  });

  test("claims the booking payment id before persisting the payment record", async () => {
    const stripeRepository = {
      getStripeAccountId: jest.fn().mockResolvedValue("acct_live"),
      createPaymentIntent: jest.fn().mockResolvedValue({
        stripePaymentId: "pi_new",
        stripeClientSecret: "secret_new",
        breakdown: { customerPays: 12500 },
      }),
      addPaymentToTable: jest.fn().mockResolvedValue(undefined),
      updatePaymentId: jest.fn().mockResolvedValue(true),
      clearPaymentId: jest.fn().mockResolvedValue(undefined),
    };
    const service = new PaymentService({ stripeRepository });

    await expect(service.create("host-1", "booking-1", "property-1", {
      arrivalDate: 1790899200000,
      departureDate: 1791072000000,
    })).resolves.toEqual({
      stripeClientSecret: "secret_new",
      stripePaymentId: "pi_new",
      bookingId: "booking-1",
    });

    expect(stripeRepository.updatePaymentId).toHaveBeenCalledWith(
      "booking-1",
      "pi_new",
      12500,
      { expectedPaymentId: null, commission: null }
    );
    expect(stripeRepository.addPaymentToTable).toHaveBeenCalledWith({
      stripePaymentId: "pi_new",
      stripeClientSecret: "secret_new",
      breakdown: { customerPays: 12500 },
    });
    expect(stripeRepository.updatePaymentId.mock.invocationCallOrder[0]).toBeLessThan(
      stripeRepository.addPaymentToTable.mock.invocationCallOrder[0]
    );
  });

  test("reuses an existing PaymentIntent instead of creating another one", async () => {
    const stripeRepository = {
      getPaymentIntentByPaymentId: jest.fn().mockResolvedValue({
        id: "pi_existing",
        client_secret: "secret_existing",
        amount: 10000,
        status: "requires_payment_method",
      }),
      getPaymentIntentAmount: jest.fn().mockResolvedValue(10000),
      cancelPaymentIntent: jest.fn(),
      addPaymentToTable: jest.fn().mockResolvedValue(undefined),
      getStripeAccountId: jest.fn(),
      createPaymentIntent: jest.fn(),
      updatePaymentId: jest.fn().mockResolvedValue(true),
    };
    const service = new PaymentService({ stripeRepository });

    await expect(service.create("host-1", "booking-1", "property-1", {
      arrivalDate: 1790899200000,
      departureDate: 1791072000000,
    }, { existingPaymentId: "pi_existing" })).resolves.toEqual({
      stripeClientSecret: "secret_existing",
      stripePaymentId: "pi_existing",
      bookingId: "booking-1",
    });

    expect(stripeRepository.getPaymentIntentByPaymentId).toHaveBeenCalledWith("pi_existing");
    expect(stripeRepository.updatePaymentId).toHaveBeenCalledWith(
      "booking-1",
      "pi_existing",
      null,
      { expectedPaymentId: "pi_existing", commission: null }
    );
    expect(stripeRepository.addPaymentToTable).toHaveBeenCalledWith({
      stripePaymentId: "pi_existing",
      stripeClientSecret: "secret_existing",
    });
    expect(stripeRepository.createPaymentIntent).not.toHaveBeenCalled();
  });

  test("replaces a saved Direct Booking PaymentIntent when its application fee no longer matches the commission snapshot", async () => {
    const commission = {
      rate: 0.045,
      rateBasisPoints: 450,
      commissionAmountCents: 4500,
      annualRevenueCents: 25_000_000,
      year: 2026,
      commissionableAccommodationCents: 100_000,
    };
    const stripeRepository = {
      getPaymentIntentByPaymentId: jest.fn().mockResolvedValue({
        id: "pi_old_fee",
        client_secret: "secret_old_fee",
        amount: 12500,
        application_fee_amount: 4900,
        status: "requires_payment_method",
      }),
      getPaymentIntentAmount: jest.fn().mockResolvedValue(12500),
      cancelPaymentIntent: jest.fn().mockResolvedValue({ id: "pi_old_fee", status: "canceled" }),
      getStripeAccountId: jest.fn().mockResolvedValue("acct_live"),
      createPaymentIntent: jest.fn().mockResolvedValue({
        stripePaymentId: "pi_new_fee",
        stripeClientSecret: "secret_new_fee",
        breakdown: { customerPays: 12500 },
        commission,
      }),
      updatePaymentId: jest.fn().mockResolvedValue(true),
      addPaymentToTable: jest.fn().mockResolvedValue(undefined),
    };
    const service = new PaymentService({ stripeRepository });

    await expect(service.create("host-1", "booking-1", "property-1", {
      arrivalDate: 1790899200000,
      departureDate: 1791072000000,
    }, {
      existingPaymentId: "pi_old_fee",
      commission,
    })).resolves.toMatchObject({
      stripePaymentId: "pi_new_fee",
      stripeClientSecret: "secret_new_fee",
    });

    expect(stripeRepository.cancelPaymentIntent).toHaveBeenCalledWith("pi_old_fee");
    expect(stripeRepository.createPaymentIntent).toHaveBeenCalledWith(
      "acct_live",
      "property-1",
      { arrivalDate: 1790899200000, departureDate: 1791072000000 },
      "booking-1",
      expect.objectContaining({ commission, hostId: "host-1" })
    );
    expect(stripeRepository.updatePaymentId).toHaveBeenCalledWith(
      "booking-1",
      "pi_new_fee",
      12500,
      { expectedPaymentId: "pi_old_fee", commission }
    );
  });

  test("refreshes the saved commission snapshot when reusing an existing matching PaymentIntent", async () => {
    const commission = {
      rate: 0.045,
      rateBasisPoints: 450,
      commissionAmountCents: 4500,
      annualRevenueCents: 25_000_000,
      year: 2026,
      commissionableAccommodationCents: 100_000,
    };
    const stripeRepository = {
      getPaymentIntentByPaymentId: jest.fn().mockResolvedValue({
        id: "pi_existing_direct",
        client_secret: "secret_existing_direct",
        amount: 12500,
        application_fee_amount: 4500,
        status: "requires_payment_method",
      }),
      getPaymentIntentAmount: jest.fn().mockResolvedValue(12500),
      cancelPaymentIntent: jest.fn(),
      addPaymentToTable: jest.fn().mockResolvedValue(undefined),
      getStripeAccountId: jest.fn(),
      createPaymentIntent: jest.fn(),
      updatePaymentId: jest.fn().mockResolvedValue(true),
    };
    const service = new PaymentService({ stripeRepository });

    await expect(service.create("host-1", "booking-1", "property-1", {
      arrivalDate: 1790899200000,
      departureDate: 1791072000000,
    }, {
      existingPaymentId: "pi_existing_direct",
      commission,
    })).resolves.toMatchObject({
      stripePaymentId: "pi_existing_direct",
      stripeClientSecret: "secret_existing_direct",
    });

    expect(stripeRepository.updatePaymentId).toHaveBeenCalledWith(
      "booking-1",
      "pi_existing_direct",
      null,
      { expectedPaymentId: "pi_existing_direct", commission }
    );
    expect(stripeRepository.createPaymentIntent).not.toHaveBeenCalled();
    expect(stripeRepository.cancelPaymentIntent).not.toHaveBeenCalled();
  });

  test("cancels and replaces an existing PaymentIntent when the booking amount changes", async () => {
    const stripeRepository = {
      getPaymentIntentByPaymentId: jest.fn().mockResolvedValue({
        id: "pi_old",
        client_secret: "secret_old",
        amount: 10000,
        status: "requires_payment_method",
      }),
      getPaymentIntentAmount: jest.fn().mockResolvedValue(12500),
      cancelPaymentIntent: jest.fn().mockResolvedValue({ id: "pi_old", status: "canceled" }),
      getStripeAccountId: jest.fn().mockResolvedValue("acct_live"),
      createPaymentIntent: jest.fn().mockResolvedValue({
        stripePaymentId: "pi_repriced",
        stripeClientSecret: "secret_repriced",
        breakdown: { customerPays: 12500 },
      }),
      addPaymentToTable: jest.fn().mockResolvedValue(undefined),
      updatePaymentId: jest.fn().mockResolvedValue(true),
      clearPaymentId: jest.fn().mockResolvedValue(undefined),
    };
    const service = new PaymentService({ stripeRepository });
    const dates = { arrivalDate: 1790899200000, departureDate: 1791072000000 };

    await expect(service.create("host-1", "booking-1", "property-1", dates, {
      existingPaymentId: "pi_old",
    })).resolves.toEqual({
      stripeClientSecret: "secret_repriced",
      stripePaymentId: "pi_repriced",
      bookingId: "booking-1",
    });

    expect(stripeRepository.cancelPaymentIntent).toHaveBeenCalledWith("pi_old");
    expect(stripeRepository.createPaymentIntent).toHaveBeenCalledWith(
      "acct_live",
      "property-1",
      dates,
      "booking-1",
      expect.objectContaining({ hostId: "host-1", attemptId: expect.any(String) })
    );
    expect(stripeRepository.updatePaymentId).toHaveBeenCalledWith(
      "booking-1",
      "pi_repriced",
      12500,
      { expectedPaymentId: "pi_old", commission: null }
    );
    expect(stripeRepository.addPaymentToTable).toHaveBeenCalledWith({
      stripePaymentId: "pi_repriced",
      stripeClientSecret: "secret_repriced",
      breakdown: { customerPays: 12500 },
    });
  });

  test("cancels a competing PaymentIntent instead of overwriting the booking payment id", async () => {
    const stripeRepository = {
      getStripeAccountId: jest.fn().mockResolvedValue("acct_live"),
      createPaymentIntent: jest.fn().mockResolvedValue({
        stripePaymentId: "pi_losing",
        stripeClientSecret: "secret_losing",
        breakdown: { customerPays: 12500 },
      }),
      updatePaymentId: jest.fn().mockResolvedValue(false),
      addPaymentToTable: jest.fn(),
      cancelPaymentIntent: jest.fn().mockResolvedValue(undefined),
      clearPaymentId: jest.fn(),
    };
    const service = new PaymentService({ stripeRepository });

    await expect(
      service.create("host-1", "booking-1", "property-1", {
        arrivalDate: 1790899200000,
        departureDate: 1791072000000,
      })
    ).rejects.toThrow("Another payment attempt already owns this booking.");

    expect(stripeRepository.cancelPaymentIntent).toHaveBeenCalledWith("pi_losing");
    expect(stripeRepository.clearPaymentId).not.toHaveBeenCalled();
    expect(stripeRepository.addPaymentToTable).not.toHaveBeenCalled();
  });

  test("does not replace an existing PaymentIntent once Stripe has started processing it", async () => {
    const stripeRepository = {
      getPaymentIntentByPaymentId: jest.fn().mockResolvedValue({
        id: "pi_processing",
        client_secret: "secret_processing",
        amount: 10000,
        status: "processing",
      }),
      getPaymentIntentAmount: jest.fn().mockResolvedValue(12500),
      cancelPaymentIntent: jest.fn(),
      getStripeAccountId: jest.fn(),
      createPaymentIntent: jest.fn(),
      addPaymentToTable: jest.fn(),
      updatePaymentId: jest.fn(),
    };
    const service = new PaymentService({ stripeRepository });

    await expect(service.create("host-1", "booking-1", "property-1", {
      arrivalDate: 1790899200000,
      departureDate: 1791072000000,
    }, { existingPaymentId: "pi_processing" })).rejects.toThrow("The existing payment has progressed and cannot be replaced safely.");

    expect(stripeRepository.cancelPaymentIntent).not.toHaveBeenCalled();
    expect(stripeRepository.createPaymentIntent).not.toHaveBeenCalled();
  });

  test("keeps the inquiry unaccepted when Stripe cannot prepare payment", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    const preparedAcceptance = {
      bookingId: "booking-1",
      hostId: "host-1",
      propertyId: "property-1",
      dates: { arrivalDate: 1790899200000, departureDate: 1791072000000 },
      paymentId: null,
      commission: null,
    };
    const bookingService = {
      prepareInquiryAcceptance: jest.fn().mockResolvedValue(preparedAcceptance),
      completeInquiryAcceptance: jest.fn(),
    };
    const paymentService = {
      create: jest.fn().mockRejectedValue(new Error("Stripe destination is unavailable.")),
    };
    const controller = new ReservationController({ bookingService, paymentService });

    const response = await controller.acceptInquiry("booking-1", "Bearer host-token");

    expect(response.statusCode).toBe(502);
    expect(response.response).toMatchObject({
      bookingId: "booking-1",
      status: "Inquiry",
      paymentSetupFailed: true,
    });
    expect(response.response.message).toContain("inquiry was not accepted");
    expect(bookingService.prepareInquiryAcceptance).toHaveBeenCalledTimes(1);
    expect(bookingService.completeInquiryAcceptance).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  test("retry action returns the client secret for the authenticated guest", async () => {
    const booking = {
      bookingId: "booking-1",
      hostId: "host-1",
      propertyId: "property-1",
      dates: { arrivalDate: 1790899200000, departureDate: 1791072000000 },
      paymentId: null,
    };
    const bookingService = {
      getPaymentRetryDetails: jest.fn().mockResolvedValue(booking),
    };
    const paymentService = {
      create: jest.fn().mockResolvedValue({ stripeClientSecret: "secret_retry" }),
    };
    const controller = new ReservationController({ bookingService, paymentService });

    const response = await controller.patch({
      headers: { Authorization: "Bearer guest-token" },
      body: JSON.stringify({ action: "retry-payment-setup", bookingId: "booking-1" }),
    });

    expect(response.statusCode).toBe(200);
    expect(response.response).toEqual({
      bookingId: "booking-1",
      stripeClientSecret: "secret_retry",
    });
    expect(paymentService.create).toHaveBeenCalledWith(
      "host-1",
      "booking-1",
      "property-1",
      booking.dates,
      { existingPaymentId: null }
    );
  });
  test("returns a guest-safe 502 when retry setup fails", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    const bookingService = {
      getPaymentRetryDetails: jest.fn().mockResolvedValue({
        bookingId: "booking-1",
        hostId: "host-1",
        propertyId: "property-1",
        dates: { arrivalDate: 1790899200000, departureDate: 1791072000000 },
        paymentId: null,
      }),
    };
    const paymentService = {
      create: jest.fn().mockRejectedValue(new Error("No such account: acct_private_123")),
    };
    const controller = new ReservationController({ bookingService, paymentService });

    const response = await controller.patch({
      headers: { Authorization: "Bearer guest-token" },
      body: JSON.stringify({ action: "retry-payment-setup", bookingId: "booking-1" }),
    });

    expect(response.statusCode).toBe(502);
    expect(response.response).toEqual({
      bookingId: "booking-1",
      status: "Awaiting Payment",
      paymentSetupFailed: true,
      message: "We could not prepare your payment. Please try again later.",
    });
    expect(JSON.stringify(response.response)).not.toContain("acct_private_123");
    consoleError.mockRestore();
  });

  test("keeps a claimed PaymentIntent assigned when payment-row persistence fails so a retry can recover it", async () => {
    const stripeRepository = {
      getStripeAccountId: jest.fn().mockResolvedValue("acct_live"),
      createPaymentIntent: jest.fn().mockResolvedValue({
        stripePaymentId: "pi_claimed",
        stripeClientSecret: "secret_claimed",
        breakdown: { customerPays: 12500 },
      }),
      updatePaymentId: jest.fn().mockResolvedValue(true),
      addPaymentToTable: jest.fn().mockRejectedValue(new Error("payment table unavailable")),
      cancelPaymentIntent: jest.fn(),
      clearPaymentId: jest.fn(),
    };
    const service = new PaymentService({ stripeRepository });

    await expect(
      service.create("host-1", "booking-1", "property-1", {
        arrivalDate: 1790899200000,
        departureDate: 1791072000000,
      })
    ).rejects.toThrow("payment table unavailable");

    expect(stripeRepository.updatePaymentId).toHaveBeenCalledWith(
      "booking-1",
      "pi_claimed",
      12500,
      { expectedPaymentId: null, commission: null }
    );
    expect(stripeRepository.cancelPaymentIntent).not.toHaveBeenCalled();
    expect(stripeRepository.clearPaymentId).not.toHaveBeenCalled();
  });

  test("cancels a PaymentIntent when the conditional booking claim throws", async () => {
    const stripeRepository = {
      getStripeAccountId: jest.fn().mockResolvedValue("acct_live"),
      createPaymentIntent: jest.fn().mockResolvedValue({
        stripePaymentId: "pi_ambiguous_claim",
        stripeClientSecret: "secret_ambiguous_claim",
        breakdown: { customerPays: 12500 },
      }),
      updatePaymentId: jest.fn().mockRejectedValue(new Error("database write outcome unknown")),
      addPaymentToTable: jest.fn(),
      cancelPaymentIntent: jest.fn().mockResolvedValue(undefined),
    };
    const service = new PaymentService({ stripeRepository });

    await expect(service.create("host-1", "booking-1", "property-1", {
      arrivalDate: 1790899200000,
      departureDate: 1791072000000,
    })).rejects.toThrow("database write outcome unknown");

    expect(stripeRepository.cancelPaymentIntent).toHaveBeenCalledWith("pi_ambiguous_claim");
    expect(stripeRepository.addPaymentToTable).not.toHaveBeenCalled();
  });

});
