const originalTestEnv = process.env.TEST;
const hadTestEnv = Object.hasOwn(process.env, "TEST");
process.env.TEST = "true";

jest.mock("@aws-sdk/client-lambda", () => ({
  LambdaClient: jest.fn().mockImplementation(() => ({ send: jest.fn() })),
  InvokeCommand: jest.fn().mockImplementation((input) => input),
}));

const BookingService = require("../../functions/General-Bookings-CRUD-Bookings-develop/business/bookingService.js").default;
const { BadRequestException } = require("../../functions/General-Bookings-CRUD-Bookings-develop/util/exception/badRequestException.js");

const HOST_ID = "host-1";
const GUEST_ID = "guest-1";
const AUTH_TOKEN = "valid-auth-token";

const buildService = ({ userId, checkedOutAt }) => {
  const reservationRepository = {
    getBookingById: jest.fn(async () => ({
      response: {
        id: "booking-1",
        hostid: HOST_ID,
        guestid: GUEST_ID,
        property_id: "property-1",
        status: "Paid",
        arrivaldate: Date.parse("2026-06-01T00:00:00.000Z"),
        departuredate: Date.parse("2026-06-03T00:00:00.000Z"),
        checked_out_at: checkedOutAt,
      },
    })),
    assertNoBookingConflict: jest.fn(),
    updateBookingDates: jest.fn(),
    updateBookingSpecialRequest: jest.fn(async () => ({ statusCode: 200 })),
    updateBookingStatus: jest.fn(),
  };
  const service = new BookingService({
    reservationRepository,
    authManager: { authenticateUser: jest.fn(async () => ({ sub: userId })) },
    externalCalendarService: { ensureNoExternalConflict: jest.fn() },
    priceLabsBookingNotifier: { notifyBookingChange: jest.fn() },
  });
  return { service, reservationRepository };
};

afterAll(() => {
  if (hadTestEnv) {
    process.env.TEST = originalTestEnv;
  } else {
    delete process.env.TEST;
  }
});

const CLOSED_MESSAGE = "This stay is closed and can no longer be changed.";

describe("a closed booking cannot be changed", () => {
  test("the host cannot change the dates of a stay that is checked out", async () => {
    const { service, reservationRepository } = buildService({ userId: HOST_ID, checkedOutAt: 1792281600000 });

    const attempt = service.modifyBookingDates("booking-1", "2026-06-05", "2026-06-07", AUTH_TOKEN);

    await expect(attempt).rejects.toBeInstanceOf(BadRequestException);
    await expect(attempt).rejects.toThrow(CLOSED_MESSAGE);
    expect(reservationRepository.updateBookingDates).not.toHaveBeenCalled();
  });

  test("the guest cannot change the special request of a stay that is checked out", async () => {
    const { service, reservationRepository } = buildService({ userId: GUEST_ID, checkedOutAt: 1792281600000 });

    await expect(service.updateSpecialRequest("booking-1", "Late check-in", AUTH_TOKEN)).rejects.toThrow(CLOSED_MESSAGE);
    expect(reservationRepository.updateBookingSpecialRequest).not.toHaveBeenCalled();
  });

  test.each([
    ["host", HOST_ID],
    ["guest", GUEST_ID],
  ])("the %s cannot cancel a stay that is checked out", async (_role, userId) => {
    const { service, reservationRepository } = buildService({ userId, checkedOutAt: 1792281600000 });

    await expect(service.cancelBooking("booking-1", AUTH_TOKEN)).rejects.toThrow(CLOSED_MESSAGE);
    expect(reservationRepository.updateBookingStatus).not.toHaveBeenCalled();
  });

  test("a paid stay that is not checked out can still be changed", async () => {
    const { service, reservationRepository } = buildService({ userId: GUEST_ID, checkedOutAt: null });

    await service.updateSpecialRequest("booking-1", "Late check-in", AUTH_TOKEN);

    expect(reservationRepository.updateBookingSpecialRequest).toHaveBeenCalledWith("booking-1", "Late check-in");
  });
});
