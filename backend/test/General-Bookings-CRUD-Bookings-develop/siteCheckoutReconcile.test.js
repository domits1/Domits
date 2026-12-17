import SiteCheckoutReconcileService from "../../functions/General-Bookings-CRUD-Bookings-develop/business/siteCheckoutReconcileService.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 8, 12);
const FLAG = "DIRECT_BOOKING_SITE_CHECKOUT_ENABLED";

const siteBooking = (overrides = {}) => ({
  id: "booking-1",
  property_id: "property-1",
  hostid: "host-1",
  arrivaldate: Date.UTC(2027, 4, 10),
  departuredate: Date.UTC(2027, 4, 17),
  status: "Awaiting Payment",
  booking_source: "STANDALONE_SITE",
  paymentid: "cs_test_1",
  total_price_minor: "245000",
  guest_email: "guest@example.test",
  guestname: "Guest One",
  public_booking_ref: "DBW-ABCDEFGHJK",
  ...overrides,
});

const checkoutSession = (overrides = {}) => ({
  id: "cs_test_1",
  status: "open",
  payment_status: "unpaid",
  amount_total: 245000,
  currency: "eur",
  payment_intent: null,
  expires_at: Math.floor((NOW + DAY_MS) / 1000),
  metadata: { bookingId: "booking-1" },
  ...overrides,
});

const isOpenCheckout = (row) =>
  row.status === "Awaiting Payment" && row.booking_source === "STANDALONE_SITE" && row.paymentid.startsWith("cs_");

const buildBookingStore = (rows) => {
  const store = { rows: rows.map((row) => ({ ...row })), outbox: [], channex: [] };
  const findOpen = (bookingId, sessionId) =>
    store.rows.find((row) => row.id === bookingId && row.status === "Awaiting Payment" && row.paymentid === sessionId);
  store.repository = {
    listOpenSiteCheckouts: jest.fn(async (limit) =>
      store.rows
        .filter(isOpenCheckout)
        .slice(0, limit)
        .map((row) => ({ ...row }))
    ),
    markSiteCheckoutPaid: jest.fn(async ({ bookingId, sessionId, paymentIntentId }) => {
      const row = findOpen(bookingId, sessionId);
      if (!row) return false;
      Object.assign(row, { status: "Paid", paymentid: paymentIntentId });
      store.outbox.push({ bookingId, eventType: "BOOKING_PAID" });
      return true;
    }),
    flagLateSitePayment: jest.fn(async ({ bookingId, sessionId, paymentIntentId }) => {
      const row = store.rows.find(
        (candidate) =>
          candidate.id === bookingId &&
          candidate.paymentid === sessionId &&
          candidate.status !== "Awaiting Payment" &&
          !candidate.refund_error
      );
      if (!row) return false;
      Object.assign(row, { refund_status: "unknown", refund_error: `Payment ${paymentIntentId} came in late.` });
      return true;
    }),
    failSiteCheckout: jest.fn(async ({ bookingId, sessionId, channexChange }) => {
      const row = findOpen(bookingId, sessionId);
      if (!row) return false;
      row.status = "Failed";
      if (channexChange) store.channex.push(channexChange);
      return true;
    }),
  };
  return store;
};

const notOpenError = () =>
  Object.assign(new Error('Only Checkout Sessions with a status in ["open"] can be expired.'), {
    type: "StripeInvalidRequestError",
  });

const buildStripe = (sessions, paymentIntents = []) => {
  const stripe = { sessions: new Map(sessions.map((session) => [session.id, { ...session }])) };
  stripe.repository = {
    retrievePaymentIntent: jest.fn(async (paymentIntentId) => {
      const paymentIntent = paymentIntents.find((candidate) => candidate.id === paymentIntentId);
      if (!paymentIntent) throw Object.assign(new Error("No such payment_intent"), { code: "resource_missing" });
      return { ...paymentIntent };
    }),
    retrieveSession: jest.fn(async (sessionId) => {
      const session = stripe.sessions.get(sessionId);
      if (!session) throw Object.assign(new Error("No such checkout.session"), { code: "resource_missing" });
      return { ...session };
    }),
    expireSession: jest.fn(async (sessionId) => {
      const session = stripe.sessions.get(sessionId);
      if (session.status !== "open") {
        throw notOpenError();
      }
      session.status = "expired";
      return { ...session };
    }),
  };
  return stripe;
};

const latePayment = (overrides = {}) => ({
  id: "pi_1",
  status: "succeeded",
  amount: 245000,
  currency: "eur",
  metadata: { bookingId: "booking-1" },
  ...overrides,
});

const buildNotifier = () => ({ paid: jest.fn(async () => undefined), expired: jest.fn(async () => undefined) });

const buildService = (store, stripe, notifier = buildNotifier(), batchSize = 50) =>
  new SiteCheckoutReconcileService({
    reservationRepository: store.repository,
    siteCheckoutRepository: stripe.repository,
    notifier,
    clock: () => NOW,
    batchSize,
  });

describe("website checkout reconcile run", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, [FLAG]: "true" };
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  test("does nothing while the flag is off", async () => {
    delete process.env[FLAG];
    const store = buildBookingStore([siteBooking()]);
    const stripe = buildStripe([
      checkoutSession({ status: "complete", payment_status: "paid", payment_intent: "pi_1" }),
    ]);

    const summary = await buildService(store, stripe).run();

    expect(summary).toEqual({ enabled: false, checked: 0, paid: 0, expired: 0, skipped: 0, errors: 0 });
    expect(store.repository.listOpenSiteCheckouts).not.toHaveBeenCalled();
    expect(store.rows[0].status).toBe("Awaiting Payment");
  });

  test("marks a paid session Paid once and keeps the PaymentIntent id for refunds", async () => {
    const store = buildBookingStore([siteBooking()]);
    const stripe = buildStripe([
      checkoutSession({ status: "complete", payment_status: "paid", payment_intent: "pi_1" }),
    ]);

    const notifier = buildNotifier();

    const first = await buildService(store, stripe, notifier).run();
    const second = await buildService(store, stripe, notifier).run();

    expect(first).toMatchObject({ enabled: true, checked: 1, paid: 1 });
    expect(second).toMatchObject({ checked: 0, paid: 0 });
    expect(store.rows[0]).toMatchObject({ status: "Paid", paymentid: "pi_1" });
    expect(store.outbox).toHaveLength(1);
    expect(notifier.paid).toHaveBeenCalledTimes(1);
    expect(notifier.paid).toHaveBeenCalledWith(expect.objectContaining({ public_booking_ref: "DBW-ABCDEFGHJK" }));
    expect(notifier.expired).not.toHaveBeenCalled();
  });

  test("handles a payment seen by two runs at the same moment only once", async () => {
    const store = buildBookingStore([siteBooking()]);
    const stripe = buildStripe([
      checkoutSession({ status: "complete", payment_status: "paid", payment_intent: "pi_1" }),
    ]);
    const [listed] = await store.repository.listOpenSiteCheckouts(10);
    const service = buildService(store, stripe);

    const outcomes = await Promise.all([service.reconcile(listed), service.reconcile(listed)]);

    expect(outcomes.sort()).toEqual(["paid", "skipped"]);
    expect(store.outbox).toHaveLength(1);
    expect(store.rows[0].refund_error).toBeUndefined();
  });

  test("flags a paid session whose booking stopped waiting for it, and logs it without personal data", async () => {
    const store = buildBookingStore([siteBooking()]);
    const stripe = buildStripe([
      checkoutSession({ status: "complete", payment_status: "paid", payment_intent: "pi_1" }),
    ]);
    const notifier = buildNotifier();
    const [listed] = await store.repository.listOpenSiteCheckouts(10);
    store.rows[0].status = "Cancelled";

    const outcome = await buildService(store, stripe, notifier).reconcile(listed);

    expect(outcome).toBe("skipped");
    expect(store.rows[0]).toMatchObject({ status: "Cancelled", paymentid: "cs_test_1", refund_status: "unknown" });
    expect(notifier.paid).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(
      "Website checkout: a payment came in for a booking that no longer waits for it; refund it in Stripe.",
      { bookingId: "booking-1", paymentIntentId: "pi_1" }
    );
  });

  test.each([
    ["another amount", { amount_total: 100 }],
    ["another currency", { currency: "usd" }],
  ])("does not mark Paid when the session belongs to %s, and logs it", async (_, change) => {
    const store = buildBookingStore([siteBooking()]);
    const stripe = buildStripe([
      checkoutSession({ status: "complete", payment_status: "paid", payment_intent: "pi_1", ...change }),
    ]);

    const summary = await buildService(store, stripe).run();

    expect(summary).toMatchObject({ paid: 0, skipped: 1 });
    expect(store.rows[0].status).toBe("Awaiting Payment");
    expect(console.error).toHaveBeenCalledWith(
      "Website checkout: the Stripe session does not match its booking.",
      expect.objectContaining({ bookingId: "booking-1" })
    );
  });

  test("marks an expired session Failed and opens the nights again on the channels", async () => {
    const store = buildBookingStore([siteBooking()]);
    const stripe = buildStripe([checkoutSession({ status: "expired" })]);
    const notifier = buildNotifier();

    const summary = await buildService(store, stripe, notifier).run();
    await buildService(store, stripe, notifier).run();

    expect(summary).toMatchObject({ expired: 1 });
    expect(notifier.expired).toHaveBeenCalledTimes(1);
    expect(notifier.paid).not.toHaveBeenCalled();
    expect(store.rows[0].status).toBe("Failed");
    expect(store.channex).toEqual([
      expect.objectContaining({ domitsPropertyId: "property-1", dateFrom: "2027-05-10", dateTo: "2027-05-16" }),
    ]);
    expect(stripe.repository.expireSession).not.toHaveBeenCalled();
  });

  test("marks Paid once when the payment of an expired session went through after all", async () => {
    const store = buildBookingStore([siteBooking()]);
    const stripe = buildStripe(
      [checkoutSession({ status: "expired", payment_intent: "pi_1" })],
      [latePayment()]
    );
    const notifier = buildNotifier();

    const summary = await buildService(store, stripe, notifier).run();
    await buildService(store, stripe, notifier).run();

    expect(summary).toMatchObject({ paid: 1, expired: 0 });
    expect(store.rows[0]).toMatchObject({ status: "Paid", paymentid: "pi_1" });
    expect(store.outbox).toHaveLength(1);
    expect(notifier.paid).toHaveBeenCalledTimes(1);
    expect(notifier.expired).not.toHaveBeenCalled();
    expect(store.channex).toHaveLength(0);
  });

  test.each([
    ["another booking", { metadata: { bookingId: "booking-2" } }],
    ["another amount", { amount: 100 }],
    ["another currency", { currency: "usd" }],
  ])("keeps the nights blocked and logs it when the late payment belongs to %s", async (_, change) => {
    const store = buildBookingStore([siteBooking()]);
    const stripe = buildStripe(
      [checkoutSession({ status: "expired", payment_intent: "pi_1" })],
      [latePayment(change)]
    );

    const summary = await buildService(store, stripe).run();

    expect(summary).toMatchObject({ paid: 0, expired: 0, skipped: 1 });
    expect(store.rows[0].status).toBe("Awaiting Payment");
    expect(store.channex).toHaveLength(0);
    expect(console.error).toHaveBeenCalledWith(
      "Website checkout: the Stripe session does not match its booking.",
      expect.objectContaining({ bookingId: "booking-1" })
    );
  });

  test.each(["processing", "requires_action", "requires_confirmation", "requires_capture"])(
    "waits with the nights blocked while the payment of an expired session is %s",
    async (paymentStatus) => {
      const store = buildBookingStore([siteBooking()]);
      const stripe = buildStripe(
        [checkoutSession({ status: "expired", payment_intent: "pi_1" })],
        [latePayment({ status: paymentStatus })]
      );
      const notifier = buildNotifier();

      const summary = await buildService(store, stripe, notifier).run();

      expect(summary).toMatchObject({ paid: 0, expired: 0, skipped: 1 });
      expect(store.rows[0].status).toBe("Awaiting Payment");
      expect(store.channex).toHaveLength(0);
      expect(notifier.expired).not.toHaveBeenCalled();
      expect(console.warn).toHaveBeenCalledWith(
        "Website checkout: the session expired while its payment is still open; waiting for Stripe.",
        expect.objectContaining({ bookingId: "booking-1", paymentIntentId: "pi_1", paymentStatus })
      );
    }
  );

  test.each(["canceled", "requires_payment_method"])(
    "frees the nights when the expired session's payment is %s",
    async (paymentStatus) => {
      const store = buildBookingStore([siteBooking()]);
      const stripe = buildStripe(
        [checkoutSession({ status: "expired", payment_intent: { id: "pi_1" } })],
        [{ id: "pi_1", status: paymentStatus }]
      );

      const summary = await buildService(store, stripe).run();

      expect(stripe.repository.retrievePaymentIntent).toHaveBeenCalledWith("pi_1");
      expect(summary).toMatchObject({ expired: 1 });
      expect(store.rows[0].status).toBe("Failed");
    }
  );

  test("keeps the booking and counts an error when Stripe can not say what happened to the payment", async () => {
    const store = buildBookingStore([siteBooking()]);
    const stripe = buildStripe([checkoutSession({ status: "expired", payment_intent: "pi_1" })]);

    const summary = await buildService(store, stripe).run();

    expect(summary).toMatchObject({ expired: 0, errors: 1 });
    expect(store.rows[0].status).toBe("Awaiting Payment");
    expect(store.channex).toHaveLength(0);
  });

  test("never marks Paid while a completed session's payment is not paid yet", async () => {
    const store = buildBookingStore([siteBooking()]);
    const stripe = buildStripe([
      checkoutSession({ status: "complete", payment_status: "unpaid", payment_intent: "pi_1" }),
    ]);

    const summary = await buildService(store, stripe).run();

    expect(summary).toMatchObject({ paid: 0, expired: 0, skipped: 1 });
    expect(store.rows[0].status).toBe("Awaiting Payment");
  });

  test("expires an open session at Stripe first when its time is up, then frees the nights", async () => {
    const store = buildBookingStore([siteBooking()]);
    const stripe = buildStripe([checkoutSession({ expires_at: Math.floor((NOW - 1000) / 1000) })]);

    const summary = await buildService(store, stripe).run();

    expect(stripe.repository.expireSession).toHaveBeenCalledWith("cs_test_1");
    expect(summary).toMatchObject({ expired: 1 });
    expect(store.rows[0].status).toBe("Failed");
  });

  test("marks Paid, never Failed, when the guest pays just as the time runs out", async () => {
    const store = buildBookingStore([siteBooking()]);
    const stripe = buildStripe([checkoutSession({ expires_at: Math.floor((NOW - 1000) / 1000) })]);
    stripe.repository.expireSession.mockImplementationOnce(async (sessionId) => {
      Object.assign(stripe.sessions.get(sessionId), {
        status: "complete",
        payment_status: "paid",
        payment_intent: "pi_1",
      });
      throw notOpenError();
    });

    const summary = await buildService(store, stripe).run();

    expect(summary).toMatchObject({ paid: 1, expired: 0 });
    expect(store.rows[0]).toMatchObject({ status: "Paid", paymentid: "pi_1" });
    expect(store.channex).toHaveLength(0);
  });

  test("keeps settling the checkout of a host who is no longer on the list", async () => {
    process.env.DIRECT_BOOKING_SITE_CHECKOUT_ACCOUNT_IDS = "host-2";
    const store = buildBookingStore([siteBooking()]);
    const stripe = buildStripe([checkoutSession({ status: "complete", payment_status: "paid", payment_intent: "pi_1" })]);

    const summary = await buildService(store, stripe).run();

    expect(summary).toMatchObject({ paid: 1 });
    expect(store.rows[0]).toMatchObject({ status: "Paid", paymentid: "pi_1" });
  });

  test("leaves an open session alone while there is still time", async () => {
    const store = buildBookingStore([siteBooking()]);
    const stripe = buildStripe([checkoutSession()]);

    const summary = await buildService(store, stripe).run();

    expect(summary).toMatchObject({ checked: 1, paid: 0, expired: 0, skipped: 1 });
    expect(stripe.repository.expireSession).not.toHaveBeenCalled();
    expect(store.rows[0].status).toBe("Awaiting Payment");
  });

  test("goes on with the next booking when Stripe fails for one, and logs it", async () => {
    const store = buildBookingStore([siteBooking({ id: "booking-0", paymentid: "cs_missing" }), siteBooking()]);
    const stripe = buildStripe([
      checkoutSession({ status: "complete", payment_status: "paid", payment_intent: "pi_1" }),
    ]);

    const summary = await buildService(store, stripe).run();

    expect(summary).toMatchObject({ checked: 2, paid: 1, errors: 1 });
    expect(store.rows[1].status).toBe("Paid");
    expect(console.error).toHaveBeenCalledWith(
      "Website checkout: a booking could not be reconciled.",
      expect.objectContaining({ bookingId: "booking-0" })
    );
  });

  test("keeps the booking Paid when the email fails, and logs it", async () => {
    const store = buildBookingStore([siteBooking()]);
    const stripe = buildStripe([
      checkoutSession({ status: "complete", payment_status: "paid", payment_intent: "pi_1" }),
    ]);
    const notifier = buildNotifier();
    notifier.paid.mockRejectedValueOnce(new Error("SES is down"));

    const summary = await buildService(store, stripe, notifier).run();

    expect(summary).toMatchObject({ paid: 1, errors: 0 });
    expect(store.rows[0].status).toBe("Paid");
    expect(console.error).toHaveBeenCalledWith(
      "Website checkout: an email could not be sent.",
      expect.objectContaining({ bookingId: "booking-1", email: "paid" })
    );
  });

  test.each([
    ["an expired session", { status: "expired" }],
    ["an open session whose time is up", { expires_at: Math.floor((NOW - 1000) / 1000) }],
  ])("leaves the booking alone when %s belongs to another booking", async (_, change) => {
    const store = buildBookingStore([siteBooking()]);
    const stripe = buildStripe([checkoutSession({ ...change, metadata: { bookingId: "booking-2" } })]);

    const summary = await buildService(store, stripe).run();

    expect(summary).toMatchObject({ skipped: 1, expired: 0 });
    expect(store.rows[0].status).toBe("Awaiting Payment");
    expect(store.channex).toHaveLength(0);
    expect(stripe.repository.expireSession).not.toHaveBeenCalled();
  });

  test("counts an error and keeps the booking when Stripe refuses the expire for another reason", async () => {
    const store = buildBookingStore([siteBooking()]);
    const stripe = buildStripe([checkoutSession({ expires_at: Math.floor((NOW - 1000) / 1000) })]);
    stripe.repository.expireSession.mockRejectedValueOnce(new Error("Stripe is down"));

    const summary = await buildService(store, stripe).run();

    expect(summary).toMatchObject({ errors: 1, skipped: 0 });
    expect(store.rows[0].status).toBe("Awaiting Payment");
  });

  test("warns when a run is full, so later bookings wait for the next run", async () => {
    const store = buildBookingStore([siteBooking({ id: "booking-0", paymentid: "cs_0" }), siteBooking()]);
    const stripe = buildStripe([
      checkoutSession({ id: "cs_0", metadata: { bookingId: "booking-0" } }),
      checkoutSession(),
    ]);
    jest.spyOn(console, "warn").mockImplementation(() => undefined);

    await buildService(store, stripe, buildNotifier(), 1).run();

    expect(console.warn).toHaveBeenCalledWith("Website checkout: the run was full.", { batchSize: 1 });
  });
});
