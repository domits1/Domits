import SiteCheckoutAcceptService from "../../functions/General-Bookings-CRUD-Bookings-develop/business/siteCheckoutAcceptService.js";
import DirectBookingCommissionService from "../../functions/General-Bookings-CRUD-Bookings-develop/business/directBookingCommissionService.js";
import ConflictException from "../../functions/General-Bookings-CRUD-Bookings-develop/util/exception/ConflictException.js";

const NOW = Date.UTC(2026, 11, 8, 12, 0, 30);
const EXPIRES_AT = Math.floor(Date.UTC(2026, 11, 8, 12, 0, 0) / 1000) + 23 * 60 * 60;

const siteRequest = (overrides = {}) => ({
  id: "booking-1",
  property_id: "property-1",
  hostid: "host-1",
  site_id: "site-1",
  arrivaldate: Date.UTC(2027, 4, 10),
  departuredate: Date.UTC(2027, 4, 17),
  status: "Inquiry",
  booking_source: "STANDALONE_SITE",
  paymentid: "FAILED: ",
  total_price_minor: "245000",
  commissionable_accommodation_cents: "240000",
  guest_email: "guest@example.test",
  guestname: "Guest One",
  public_booking_ref: "DBW-ABCDEFGHJK",
  ...overrides,
});

const PAYOUTS_NOT_READY = "Connect your Stripe account under Finance";
const OLD_REQUEST = "ask the guest to send a new request";
const CLOSED = "Selected dates are not available.";
const BOOKED = "Selected dates are unavailable due to an external booking.";
const SITE_NOT_PUBLISHED = "Your website has no published address yet. Publish it before you accept its requests.";
const NOT_IN_EUROS = "Website payments only work in euros";
const READY_ACCOUNT = { charges_enabled: true, payouts_enabled: true, capabilities: { transfers: "active" } };

const buildWorld = ({ plan = "essentials", account = READY_ACCOUNT } = {}) => {
  const world = { rows: [siteRequest()], sessions: new Map(), idempotency: new Map(), emails: [], sequence: 0 };
  world.reservationRepository = {
    getBookingById: jest.fn(async (id) => ({ response: { ...world.rows.find((row) => row.id === id) } })),
    acceptInquiryWithOverlapDecline: jest.fn(async ({ bookingId, acceptedValues }) => {
      const row = world.rows.find((candidate) => candidate.id === bookingId);
      if (row.status !== "Inquiry") return { accepted: false, declinedCount: 0 };
      Object.assign(row, { status: "Awaiting Payment" }, acceptedValues);
      return { accepted: true, declinedCount: 0 };
    }),
  };
  world.siteCheckoutRepository = {
    findConnectedAccountId: jest.fn(async (hostId) => (account ? `acct_${hostId}` : null)),
    retrieveAccount: jest.fn(async (accountId) => ({ id: accountId, ...account })),
    findSiteUrl: jest.fn(async () => "https://al-monumento.example.test"),
    createSession: jest.fn(async (params, { idempotencyKey }) => {
      const sent = JSON.stringify(params);
      const earlier = world.idempotency.get(idempotencyKey);
      if (earlier && earlier.sent !== sent)
        throw Object.assign(new Error("Keys for idempotent requests"), { statusCode: 400 });
      if (earlier) return earlier.session;
      world.sequence += 1;
      const session = {
        id: `cs_test_${world.sequence}`,
        url: `https://checkout.stripe.test/c/pay/cs_test_${world.sequence}`,
        status: "open",
      };
      world.sessions.set(session.id, session);
      world.idempotency.set(idempotencyKey, { sent, session });
      return session;
    }),
    expireSession: jest.fn(async (sessionId) => Object.assign(world.sessions.get(sessionId), { status: "expired" })),
  };
  world.notifier = {
    propertyName: jest.fn(async () => "Al Monumento"),
    paymentLink: jest.fn(async (booking, link) => {
      world.emails.push({ to: booking.guest_email, url: link.url });
    }),
  };
  world.plan = { findCurrentPlanName: jest.fn(async () => plan) };
  world.propertyRepository = { assertBookingDatesAvailable: jest.fn(async () => undefined) };
  world.externalCalendarService = { ensureNoExternalConflict: jest.fn(async () => undefined) };
  world.service = new SiteCheckoutAcceptService({
    reservationRepository: world.reservationRepository,
    siteCheckoutRepository: world.siteCheckoutRepository,
    commissionService: new DirectBookingCommissionService({ websitePlanRepository: world.plan }),
    notifier: world.notifier,
    propertyRepository: world.propertyRepository,
    externalCalendarService: world.externalCalendarService,
    clock: () => NOW,
  });
  return world;
};

const withAccount = (changes) => ({ account: { ...READY_ACCOUNT, ...changes } });
const refusedBy = (owner, method, message) => ({
  arrange: (world) => world[owner][method].mockRejectedValueOnce(new ConflictException(message)),
});
const lastSessionParams = (world) => world.siteCheckoutRepository.createSession.mock.calls.at(-1)[0];

describe("accepting a website booking request", () => {
  beforeEach(() => jest.spyOn(console, "error").mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  test("opens a Stripe Checkout for the stored quote total with the plan's commission as the only fee", async () => {
    const world = buildWorld({ plan: "elite" });

    const result = await world.service.accept(siteRequest());

    const params = lastSessionParams(world);
    expect(params).toMatchObject({
      mode: "payment",
      customer_email: "guest@example.test",
      expires_at: EXPIRES_AT,
      success_url: "https://al-monumento.example.test",
      cancel_url: "https://al-monumento.example.test",
      metadata: { bookingId: "booking-1", publicBookingRef: "DBW-ABCDEFGHJK" },
      payment_intent_data: {
        application_fee_amount: 10800,
        transfer_data: { destination: "acct_host-1" },
        receipt_email: "guest@example.test",
      },
    });
    expect(params.payment_method_types).toEqual(["card", "ideal"]);
    expect(params).not.toHaveProperty("automatic_payment_methods");
    expect(params).not.toHaveProperty("payment_method_configuration");
    expect(params.line_items).toEqual([
      expect.objectContaining({
        quantity: 1,
        price_data: expect.objectContaining({ currency: "eur", unit_amount: 245000 }),
      }),
    ]);
    expect(world.siteCheckoutRepository.createSession.mock.calls[0][1]).toEqual({
      idempotencyKey: expect.stringMatching(/^site-checkout-booking-1-[0-9a-f-]{36}$/),
    });
    expect(result).toEqual({
      bookingId: "booking-1",
      status: "Awaiting Payment",
      declinedCount: 0,
      paymentLink: {
        url: "https://checkout.stripe.test/c/pay/cs_test_1",
        expiresAt: new Date(EXPIRES_AT * 1000).toISOString(),
        emailed: true,
      },
      commission: { rate: "0.0450", amountCents: 10800 },
    });
  });

  test("fixes the session, rate and fee on the booking when it is accepted", async () => {
    const world = buildWorld({ plan: "essentials" });

    await world.service.accept(siteRequest());
    world.plan.findCurrentPlanName.mockResolvedValue("elite");

    expect(world.rows[0]).toMatchObject({
      status: "Awaiting Payment",
      paymentid: "cs_test_1",
      commission_rate: "0.0490",
      commission_amount_cents: "11760",
    });
    expect(lastSessionParams(world).payment_intent_data.application_fee_amount).toBe(11760);
  });

  test("emails the guest Stripe's own payment link, no link of ours", async () => {
    const world = buildWorld();

    await world.service.accept(siteRequest());

    expect(world.emails).toEqual([{ to: "guest@example.test", url: "https://checkout.stripe.test/c/pay/cs_test_1" }]);
  });

  test.each([
    ["the host has no connected Stripe account", { account: null }, PAYOUTS_NOT_READY],
    ["the host can not take payments yet", withAccount({ charges_enabled: false }), PAYOUTS_NOT_READY],
    ["the host can not receive payouts yet", withAccount({ payouts_enabled: false }), PAYOUTS_NOT_READY],
    [
      "the host can not receive transfers yet",
      withAccount({ capabilities: { transfers: "pending" } }),
      PAYOUTS_NOT_READY,
    ],
    [
      "the request was sent before website payments",
      { request: { commissionable_accommodation_cents: null } },
      OLD_REQUEST,
    ],
    [
      "the host closed the nights after the request",
      refusedBy("propertyRepository", "assertBookingDatesAvailable", CLOSED),
      CLOSED,
    ],
    [
      "an external calendar booked the nights",
      refusedBy("externalCalendarService", "ensureNoExternalConflict", BOOKED),
      BOOKED,
    ],
    ["the request is in another currency", { request: { currency: "USD" } }, NOT_IN_EUROS],
    ["the request has an unknown currency", { request: { currency: "XYZ" } }, NOT_IN_EUROS],
    [
      "the website has no address yet",
      { arrange: (world) => world.siteCheckoutRepository.findSiteUrl.mockResolvedValueOnce(null) },
      SITE_NOT_PUBLISHED,
    ],
  ])("refuses with 409 and creates nothing when %s", async (_, { account, request, arrange }, message) => {
    const world = buildWorld(account === undefined ? {} : { account });
    arrange?.(world);

    await expect(world.service.accept(siteRequest(request))).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining(message),
    });
    expect(world.siteCheckoutRepository.createSession).not.toHaveBeenCalled();
    expect(world.reservationRepository.acceptInquiryWithOverlapDecline).not.toHaveBeenCalled();
    expect(world.rows[0].status).toBe("Inquiry");
  });

  test.each([null, undefined, "", "EUR", "eur", " EUR "])(
    "charges a request with currency %p in euros with card and iDEAL",
    async (currency) => {
      const world = buildWorld();

      await world.service.accept(siteRequest({ currency }));

      const params = lastSessionParams(world);
      expect(params.payment_method_types).toEqual(["card", "ideal"]);
      expect(params.line_items[0].price_data.currency).toBe("eur");
    }
  );

  test("gives two accepts at the same moment their own session, keeps the stored one open and expires the other", async () => {
    const world = buildWorld();

    const outcomes = await Promise.allSettled([
      world.service.accept(siteRequest()),
      world.service.accept(siteRequest()),
    ]);

    expect(outcomes.map((outcome) => outcome.status).sort()).toEqual(["fulfilled", "rejected"]);
    const stored = world.rows[0].paymentid;
    expect(world.sessions.get(stored).status).toBe("open");
    expect(
      [...world.sessions.values()].filter((session) => session.id !== stored).map((session) => session.status)
    ).toEqual(["expired"]);
    expect(world.emails).toEqual([{ to: "guest@example.test", url: world.sessions.get(stored).url }]);
  });

  test.each([
    [
      "the dates were taken by another accept",
      "CONFLICT_EXISTING_BOOKING",
      "Dates are no longer available for this booking.",
    ],
    [
      "the host changed the dates in another tab",
      "STAY_CHANGED",
      "The dates of this request changed while you accepted it. Open the request again and accept.",
    ],
  ])("refuses and expires its session when %s", async (_, reason, message) => {
    const world = buildWorld();
    world.reservationRepository.acceptInquiryWithOverlapDecline.mockResolvedValueOnce({
      accepted: false,
      declinedCount: 0,
      reason,
    });

    await expect(world.service.accept(siteRequest())).rejects.toMatchObject({ statusCode: 400, message });
    expect(world.reservationRepository.acceptInquiryWithOverlapDecline).toHaveBeenCalledWith(
      expect.objectContaining({ refuseChangedStay: true })
    );
    expect(world.sessions.get("cs_test_1").status).toBe("expired");
    expect(world.emails).toHaveLength(0);
  });

  test("expires its session when saving the accept fails", async () => {
    const world = buildWorld();
    world.reservationRepository.acceptInquiryWithOverlapDecline.mockRejectedValueOnce(new Error("database down"));

    await expect(world.service.accept(siteRequest())).rejects.toMatchObject({
      statusCode: 500,
      message: "The accept is not confirmed; nothing was charged. Reload the request to see its status.",
    });
    expect(world.sessions.get("cs_test_1").status).toBe("expired");
    expect(world.rows[0].status).toBe("Inquiry");
  });

  test("goes on as accepted when the save reported an error but the booking holds its session", async () => {
    const world = buildWorld();
    const save = world.reservationRepository.acceptInquiryWithOverlapDecline.getMockImplementation();
    world.reservationRepository.acceptInquiryWithOverlapDecline.mockImplementationOnce(async (args) => {
      await save(args);
      throw new Error("connection reset after commit");
    });

    const result = await world.service.accept(siteRequest());

    expect(result).toMatchObject({ status: "Awaiting Payment", paymentLink: { emailed: true } });
    expect(world.sessions.get("cs_test_1").status).toBe("open");
    expect(world.emails).toHaveLength(1);
  });

  test("still accepts and hands the host the link when the email fails", async () => {
    const world = buildWorld();
    world.notifier.paymentLink.mockRejectedValueOnce(new Error("SES is down"));

    const result = await world.service.accept(siteRequest());

    expect(result.paymentLink).toMatchObject({ url: "https://checkout.stripe.test/c/pay/cs_test_1", emailed: false });
    expect(world.rows[0].status).toBe("Awaiting Payment");
  });

  test("answers 502 and creates nothing when Stripe can not create the session", async () => {
    const world = buildWorld();
    world.siteCheckoutRepository.createSession.mockRejectedValueOnce(new Error("Stripe is down"));

    await expect(world.service.accept(siteRequest())).rejects.toMatchObject({ statusCode: 502 });
    expect(world.reservationRepository.acceptInquiryWithOverlapDecline).not.toHaveBeenCalled();
    expect(world.rows[0].status).toBe("Inquiry");
  });

  test("offers card only and logs it when Stripe refuses iDEAL, so the host can still accept", async () => {
    const world = buildWorld();
    world.siteCheckoutRepository.createSession.mockRejectedValueOnce(
      Object.assign(new Error('The payment method type "ideal" is invalid.'), {
        type: "StripeInvalidRequestError",
        param: "payment_method_types",
      })
    );

    const result = await world.service.accept(siteRequest());

    const calls = world.siteCheckoutRepository.createSession.mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[0][0].payment_method_types).toEqual(["card", "ideal"]);
    expect(calls[1][0].payment_method_types).toEqual(["card"]);
    expect(calls[1][1].idempotencyKey).not.toBe(calls[0][1].idempotencyKey);
    expect(result).toMatchObject({ status: "Awaiting Payment", paymentLink: { emailed: true } });
    expect(world.rows[0].paymentid).toBe("cs_test_1");
    expect(console.error).toHaveBeenCalledWith(
      "Website checkout: Stripe refused iDEAL, so this payment link offers card only.",
      expect.objectContaining({ bookingId: "booking-1" })
    );
  });

  test("answers 502 without a second try when Stripe refuses something else", async () => {
    const world = buildWorld();
    world.siteCheckoutRepository.createSession.mockRejectedValueOnce(
      Object.assign(new Error("Invalid line_items"), { type: "StripeInvalidRequestError", param: "line_items" })
    );

    await expect(world.service.accept(siteRequest())).rejects.toMatchObject({ statusCode: 502 });
    expect(world.siteCheckoutRepository.createSession).toHaveBeenCalledTimes(1);
    expect(world.rows[0].status).toBe("Inquiry");
  });

  test("gives an accept right after a failed one a fresh session, never the expired one", async () => {
    const world = buildWorld();
    world.reservationRepository.acceptInquiryWithOverlapDecline.mockResolvedValueOnce({
      accepted: false,
      declinedCount: 0,
      reason: "CONFLICT_EXISTING_BOOKING",
    });
    await expect(world.service.accept(siteRequest())).rejects.toMatchObject({ statusCode: 400 });

    const result = await world.service.accept(siteRequest());

    expect(result.paymentLink.url).toBe("https://checkout.stripe.test/c/pay/cs_test_2");
    expect(world.sessions.get("cs_test_1").status).toBe("expired");
  });
});
