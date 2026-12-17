const originalTestEnv = process.env.TEST;
const hadTestEnv = Object.hasOwn(process.env, "TEST");
process.env.TEST = "true";

jest.mock("@aws-sdk/client-lambda", () => ({
  LambdaClient: jest.fn().mockImplementation(() => ({ send: jest.fn() })),
  InvokeCommand: jest.fn().mockImplementation((input) => input),
}));

const BookingService =
  require("../../functions/General-Bookings-CRUD-Bookings-develop/business/bookingService.js").default;
const ReservationController =
  require("../../functions/General-Bookings-CRUD-Bookings-develop/controller/reservationController.js").default;

const HOST_ID = "host-1";
const AUTH_TOKEN = "valid-auth-token";
const PAID_MESSAGE =
  "This booking was paid on your website, so its dates cannot change here: the payment is for the old dates. Ask Domits support to cancel and refund it, then let the guest book the new dates on your website.";
const AWAITING_MESSAGE =
  "This booking from your website is waiting for the guest's payment, so its dates cannot change here: the payment link is for the old dates. The link expires within a day; then ask the guest to send a new request for the new dates.";
const REQUEST_MESSAGE =
  "This request came from your website, so its dates cannot change here: its price is for the dates the guest asked for. Decline the request and let the guest send a new one for the new dates.";

const buildService = ({ userId = HOST_ID, ...booking } = {}) => {
  const stored = {
    id: "booking-1",
    hostid: HOST_ID,
    guestid: "dbw-guest-1",
    property_id: "property-1",
    booking_source: "STANDALONE_SITE",
    status: "Paid",
    arrivaldate: Date.parse("2026-06-01T00:00:00.000Z"),
    departuredate: Date.parse("2026-06-03T00:00:00.000Z"),
    ...booking,
  };
  const reservationRepository = {
    getBookingById: jest.fn(async () => ({ response: stored })),
    assertNoBookingConflict: jest.fn(),
    updateBookingDates: jest.fn(),
  };
  const service = new BookingService({
    reservationRepository,
    authManager: { authenticateUser: jest.fn(async () => ({ sub: userId })) },
    externalCalendarService: { ensureNoExternalConflict: jest.fn() },
    priceLabsBookingNotifier: { notifyBookingChange: jest.fn() },
  });
  return { service, reservationRepository };
};

const changeDates = (service) => service.modifyBookingDates("booking-1", "2026-06-05", "2026-06-07", AUTH_TOKEN);

afterAll(() => {
  if (hadTestEnv) {
    process.env.TEST = originalTestEnv;
  } else {
    delete process.env.TEST;
  }
});

describe("the dates of a website booking", () => {
  test.each([
    ["Paid", PAID_MESSAGE],
    ["Awaiting Payment", AWAITING_MESSAGE],
    ["Inquiry", REQUEST_MESSAGE],
    ["Declined", REQUEST_MESSAGE],
  ])("cannot change while it is %s, and the host is told what to do", async (status, message) => {
    const { service, reservationRepository } = buildService({ status });

    await expect(changeDates(service)).rejects.toMatchObject({ statusCode: 400, message });
    expect(reservationRepository.assertNoBookingConflict).not.toHaveBeenCalled();
    expect(reservationRepository.updateBookingDates).not.toHaveBeenCalled();
  });

  test.each(["Paid", "Inquiry"])("can still change for a marketplace booking that is %s", async (status) => {
    const { service, reservationRepository } = buildService({ booking_source: null, status });

    await changeDates(service);

    expect(reservationRepository.updateBookingDates).toHaveBeenCalledTimes(1);
  });

  test("another host gets no answer about the booking's payment", async () => {
    const { service } = buildService({ userId: "host-2" });

    await expect(changeDates(service)).rejects.toMatchObject({
      statusCode: 403,
      message: "Only the host may modify this booking.",
    });
  });

  test("reaches the dashboard as a 400 with the same text", async () => {
    const { service } = buildService({ status: "Paid" });
    const controller = new ReservationController({
      bookingService: service,
      paymentService: {},
      siteCheckoutReconcileService: {},
    });

    const answer = await controller.patch({
      headers: { Authorization: AUTH_TOKEN },
      body: JSON.stringify({
        action: "modify-booking-dates",
        bookingId: "booking-1",
        arrivalDate: "2026-06-05",
        departureDate: "2026-06-07",
      }),
    });

    expect(answer).toMatchObject({ statusCode: 400, response: PAID_MESSAGE });
  });
});
