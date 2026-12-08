const originalTestEnv = process.env.TEST;
const hadTestEnv = Object.hasOwn(process.env, "TEST");
process.env.TEST = "true";

jest.mock("@aws-sdk/client-lambda", () => ({
  LambdaClient: jest.fn().mockImplementation(() => ({ send: jest.fn() })),
  InvokeCommand: jest.fn().mockImplementation((input) => input),
}));

const BookingService = require("../../functions/General-Bookings-CRUD-Bookings-develop/business/bookingService.js").default;

describe("Direct Booking inquiry policy", () => {
  afterAll(() => {
    if (hadTestEnv) process.env.TEST = originalTestEnv;
    else delete process.env.TEST;
  });

  test("returns an existing PaymentIntent ID and saved commission snapshot for acceptance recovery", async () => {
    const commission = {
      rate: 0.049,
      rateBasisPoints: 490,
      commissionAmountCents: 3724,
      annualRevenueCents: 76000,
      year: 2026,
      commissionableAccommodationCents: 76000,
    };
    const stripeRepository = { getDirectBookingCommission: jest.fn().mockResolvedValue(commission) };
    const reservationRepository = {
      getBookingById: jest.fn().mockResolvedValue({
        response: {
          id: "booking-1",
          hostid: "host-1",
          property_id: "property-1",
          guestid: "guest-1",
          status: "Inquiry",
          booking_source: "STANDALONE_SITE",
          commissionable_accommodation_cents: "76000",
          paymentid: "pi_leftover",
          arrivaldate: 1790899200000,
          departuredate: 1791072000000,
        },
      }),
    };
    const service = new BookingService({
      stripeRepository,
      reservationRepository,
      authManager: { authenticateUser: jest.fn().mockResolvedValue({ sub: "host-1" }) },
    });

    await expect(service.prepareInquiryAcceptance("booking-1", "Bearer host-token")).resolves.toEqual({
      bookingId: "booking-1",
      hostId: "host-1",
      propertyId: "property-1",
      dates: { arrivalDate: 1790899200000, departureDate: 1791072000000 },
      paymentId: "pi_leftover",
      commission,
    });
    expect(stripeRepository.getDirectBookingCommission).toHaveBeenCalledWith("booking-1", "host-1");
  });

  test.each(["Inquiry", "Awaiting Payment", "Failed"])("blocks date changes for an unpaid Direct Booking Website reservation in %s", async (status) => {
    const reservationRepository = {
      getBookingById: jest.fn().mockResolvedValue({
        response: {
          id: "booking-1",
          hostid: "host-1",
          property_id: "property-1",
          booking_source: "STANDALONE_SITE",
          status,
          arrivaldate: Date.parse("2026-10-01T00:00:00.000Z"),
          departuredate: Date.parse("2026-10-05T00:00:00.000Z"),
        },
      }),
      assertNoBookingConflict: jest.fn(),
      updateBookingDates: jest.fn(),
    };
    const service = new BookingService({
      reservationRepository,
      authManager: { authenticateUser: jest.fn().mockResolvedValue({ sub: "host-1" }) },
      externalCalendarService: { ensureNoExternalConflict: jest.fn() },
    });

    await expect(service.modifyBookingDates(
      "booking-1",
      "2026-10-02",
      "2026-10-06",
      "Bearer host-token"
    )).rejects.toMatchObject({ statusCode: 409 });

    expect(reservationRepository.assertNoBookingConflict).not.toHaveBeenCalled();
    expect(reservationRepository.updateBookingDates).not.toHaveBeenCalled();
  });
});
