const originalEnv = process.env;
process.env = { ...originalEnv, TEST: "true" };

const BookingService =
  require("../../functions/General-Bookings-CRUD-Bookings-develop/business/bookingService.js").default;
const ReservationController =
  require("../../functions/General-Bookings-CRUD-Bookings-develop/controller/reservationController.js").default;

const { isSiteCheckoutOnFor } = require("../../functions/General-Bookings-CRUD-Bookings-develop/util/siteCheckout.js");

const FLAG = "DIRECT_BOOKING_SITE_CHECKOUT_ENABLED";
const ACCOUNTS = "DIRECT_BOOKING_SITE_CHECKOUT_ACCOUNT_IDS";
const SITE_BOOKING = {
  id: "booking-1",
  hostid: "host-1",
  property_id: "property-1",
  arrivaldate: 1000,
  departuredate: 2000,
  status: "Inquiry",
  booking_source: "STANDALONE_SITE",
};
const SITE_RESULT = {
  bookingId: "booking-1",
  status: "Awaiting Payment",
  declinedCount: 0,
  paymentLink: { url: "https://checkout.stripe.test/c/pay/cs_1", expiresAt: "2026-12-09T11:00:00.000Z", emailed: true },
  commission: { rate: "0.0490", amountCents: 11760 },
};

const buildService = (booking, { user = "host-1" } = {}) => {
  const reservationRepository = {
    getBookingById: jest.fn(async () => ({ response: booking })),
    acceptInquiryWithOverlapDecline: jest.fn(async () => ({ accepted: true, declinedCount: 0 })),
  };
  const siteCheckoutAcceptService = { accept: jest.fn(async () => SITE_RESULT) };
  const service = new BookingService({
    reservationRepository,
    authManager: { authenticateUser: jest.fn(async () => ({ sub: user })) },
    siteCheckoutAcceptService,
  });
  return { service, reservationRepository, siteCheckoutAcceptService };
};

describe("accepting a request through the bookings route", () => {
  afterAll(() => {
    process.env = originalEnv;
  });

  beforeEach(() => {
    process.env[FLAG] = "true";
    process.env[ACCOUNTS] = "host-1";
  });

  test("hands a website request to the website checkout when the flag is on and its host is on the list", async () => {
    const { service, reservationRepository, siteCheckoutAcceptService } = buildService(SITE_BOOKING);

    await expect(service.acceptInquiry("booking-1", "token")).resolves.toEqual(SITE_RESULT);
    expect(siteCheckoutAcceptService.accept).toHaveBeenCalledWith(SITE_BOOKING);
    expect(reservationRepository.acceptInquiryWithOverlapDecline).not.toHaveBeenCalled();
  });

  test.each([
    ["the flag is off", SITE_BOOKING, () => delete process.env[FLAG]],
    ["the flag is off and the list says everyone", SITE_BOOKING, () => {
      delete process.env[FLAG];
      process.env[ACCOUNTS] = "*";
    }],
    ["the list is not set", SITE_BOOKING, () => delete process.env[ACCOUNTS]],
    ["the list is empty", SITE_BOOKING, () => (process.env[ACCOUNTS] = "")],
    ["the list has only spaces", SITE_BOOKING, () => (process.env[ACCOUNTS] = " \n ")],
    ["its host is not on the list", SITE_BOOKING, () => (process.env[ACCOUNTS] = "host-2, host-10")],
    ["it is a marketplace booking", { ...SITE_BOOKING, booking_source: null }, () => undefined],
  ])("keeps today's accept when %s", async (_, booking, setUp) => {
    setUp();
    const { service, reservationRepository, siteCheckoutAcceptService } = buildService(booking);

    const result = await service.acceptInquiry("booking-1", "token");

    expect(siteCheckoutAcceptService.accept).not.toHaveBeenCalled();
    expect(reservationRepository.acceptInquiryWithOverlapDecline).toHaveBeenCalled();
    expect(result).toMatchObject({ status: "Awaiting Payment", hostId: "host-1" });
  });

  test.each([
    ["alone", "host-1"],
    ["with spaces around it", "  host-1  "],
    ["between commas", "host-0,host-1,host-2"],
    ["between semicolons and spaces", "host-0; host-1"],
    ["on its own line", "host-0\nhost-1\n"],
    ["as everyone", "*"],
  ])("reads the host %s on the list", async (_, list) => {
    process.env[ACCOUNTS] = list;
    const { service, siteCheckoutAcceptService } = buildService(SITE_BOOKING);

    await service.acceptInquiry("booking-1", "token");

    expect(siteCheckoutAcceptService.accept).toHaveBeenCalledWith(SITE_BOOKING);
  });

  test.each([
    ["another case", "HOST-1"],
    ["a longer id", "host-10"],
    ["a shorter id", "host"],
  ])("does not take a host with %s for the host on the list", async (_, list) => {
    process.env[ACCOUNTS] = list;
    const { service, siteCheckoutAcceptService } = buildService(SITE_BOOKING);

    await service.acceptInquiry("booking-1", "token");

    expect(siteCheckoutAcceptService.accept).not.toHaveBeenCalled();
  });

  test.each([undefined, null, "", 42])("never lets the everyone entry through for host id %p", (hostId) => {
    process.env[ACCOUNTS] = "*";

    expect(isSiteCheckoutOnFor(hostId)).toBe(false);
  });

  test("refuses another host's website request before anything is created", async () => {
    const { service, siteCheckoutAcceptService } = buildService(SITE_BOOKING, { user: "host-2" });

    await expect(service.acceptInquiry("booking-1", "token")).rejects.toMatchObject({ statusCode: 403 });
    expect(siteCheckoutAcceptService.accept).not.toHaveBeenCalled();
  });

  test("answers the host with the payment link and never creates a marketplace payment for it", async () => {
    const paymentService = { create: jest.fn() };
    const controller = new ReservationController({
      bookingService: { acceptInquiry: jest.fn(async () => SITE_RESULT) },
      paymentService,
    });

    const response = await controller.acceptInquiry("booking-1", "token");

    expect(response).toMatchObject({ statusCode: 200, response: SITE_RESULT });
    expect(paymentService.create).not.toHaveBeenCalled();
  });

  test.each([
    ["confirmPayment", { paymentConfirmed: false, newlyPaid: false, notificationContext: null }],
    ["failPayment", { paymentConfirmed: false, paymentFailed: false, notificationContext: null }],
  ])("leaves a website checkout alone when %s gets its session id, so only Stripe decides", async (method, ignored) => {
    const reservationRepository = {
      getBookingByPaymentId: jest.fn(async () => ({ ...SITE_BOOKING, status: "Awaiting Payment" })),
    };
    const service = new BookingService({ reservationRepository, siteCheckoutAcceptService: {} });

    await expect(service[method]("cs_test_1")).resolves.toEqual(ignored);
    expect(reservationRepository.getBookingByPaymentId).not.toHaveBeenCalled();
  });
});
