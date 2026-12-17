import SiteBookingHostCancelService, {
  GUEST_JUST_PAID_MESSAGE,
} from "../../functions/General-Bookings-CRUD-Bookings-develop/business/siteBookingHostCancelService.js";

const HOST_ID = "host-1";

const storedBooking = (overrides = {}) => ({
  id: "booking-1",
  hostid: HOST_ID,
  guestid: "dbw-guest-1",
  property_id: "property-1",
  booking_source: "STANDALONE_SITE",
  status: "Paid",
  paymentid: "pi_1",
  total_price_minor: "245000",
  arrivaldate: Date.UTC(2027, 4, 10),
  departuredate: Date.UTC(2027, 4, 17),
  ...overrides,
});

const bookingStore = (row) => {
  const store = { row: { ...row }, channex: [] };
  store.repository = {
    getBookingById: jest.fn(async () => ({ response: { ...store.row } })),
    cancelSiteBookingByHost: jest.fn(async ({ booking, channexChange, refundOwedCents }) => {
      const unchanged = ["id", "hostid", "booking_source", "status", "paymentid"].every(
        (field) => store.row[field] === booking[field]
      );
      if (!unchanged) return false;
      Object.assign(store.row, { status: "Cancelled" });
      if (refundOwedCents !== null) {
        Object.assign(store.row, { refund_requested_amount: refundOwedCents, refund_status: "unknown" });
      }
      store.channex.push(channexChange);
      return true;
    }),
    recordGuestRefund: jest.fn(async (_id, refund) => {
      if (store.row.refund_status === "refunded") return;
      Object.assign(store.row, {
        refund_status: refund.refundStatus,
        refund_error: refund.refundError,
        ...(refund.stripeRefundId ? { stripe_refund_id: refund.stripeRefundId } : {}),
      });
    }),
  };
  return store;
};

const checkoutWith = (status) => {
  const session = { id: "cs_test_1", status };
  return {
    session,
    expireSession: jest.fn(async () => {
      if (session.status !== "open")
        throw new Error('Only Checkout Sessions with a status in ["open"] can be expired.');
      session.status = "expired";
      return { ...session };
    }),
    retrieveSession: jest.fn(async () => ({ ...session })),
  };
};

const refunded = (booking, amountCents) => ({
  requestedAmount: amountCents,
  refundedAmount: amountCents,
  stripeRefundId: "re_1",
  refundError: null,
  refundStatus: "refunded",
});

const serviceFor = (
  store,
  { userId = HOST_ID, refund = jest.fn(async (...args) => refunded(...args)), checkout } = {}
) => {
  const notifier = { cancelledByHost: jest.fn(async () => undefined) };
  const priceLabsBookingNotifier = { notifyBookingChange: jest.fn(async () => undefined) };
  const service = new SiteBookingHostCancelService({
    authManager: { authenticateUser: jest.fn(async () => ({ sub: userId })) },
    reservationRepository: store.repository,
    siteCheckoutRepository: checkout ?? checkoutWith("open"),
    notifier,
    priceLabsBookingNotifier,
    refund,
  });
  return { service, notifier, priceLabsBookingNotifier, refund };
};

beforeEach(() => jest.spyOn(console, "error").mockImplementation(() => undefined));
afterEach(() => jest.restoreAllMocks());

describe("a host cancels a paid website booking", () => {
  test("cancels first, refunds the full amount once, saves it, frees the nights and tells the guest", async () => {
    const store = bookingStore(storedBooking());
    const { service, notifier, priceLabsBookingNotifier, refund } = serviceFor(store);

    const answer = await service.cancel("booking-1", "token");

    expect(answer).toEqual({
      bookingId: "booking-1",
      status: "Cancelled",
      refund: { status: "refunded", amountCents: 245000 },
    });
    expect(refund).toHaveBeenCalledTimes(1);
    expect(refund).toHaveBeenCalledWith(expect.objectContaining({ id: "booking-1", status: "Paid" }), 245000);
    expect(store.repository.cancelSiteBookingByHost.mock.invocationCallOrder[0]).toBeLessThan(
      refund.mock.invocationCallOrder[0]
    );
    expect(store.row).toMatchObject({ status: "Cancelled", refund_status: "refunded", stripe_refund_id: "re_1" });
    expect(store.channex).toHaveLength(1);
    expect(notifier.cancelledByHost).toHaveBeenCalledWith(expect.objectContaining({ id: "booking-1" }), {
      paid: true,
      refunded: true,
    });
    expect(priceLabsBookingNotifier.notifyBookingChange).toHaveBeenCalledWith(HOST_ID, "booking_cancelled");
  });

  test("two cancels at the same time cancel and refund once; the other is told it is already cancelled", async () => {
    const store = bookingStore(storedBooking());
    const { service, refund } = serviceFor(store);

    const answers = await Promise.allSettled([
      service.cancel("booking-1", "token"),
      service.cancel("booking-1", "token"),
    ]);

    expect(refund).toHaveBeenCalledTimes(1);
    expect(answers.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(answers.find(({ status }) => status === "rejected").reason).toMatchObject({
      statusCode: 409,
      message: "This booking is already cancelled.",
    });
  });

  test("keeps the booking cancelled and records why when Stripe refuses the refund", async () => {
    const store = bookingStore(storedBooking());
    const refusal = jest.fn(async () => {
      throw new Error("Insufficient funds in the connected account to reverse this transfer.");
    });
    const { service, notifier } = serviceFor(store, { refund: refusal });

    const answer = await service.cancel("booking-1", "token");

    expect(answer.refund).toEqual({ status: "unknown", amountCents: 245000 });
    expect(store.row).toMatchObject({
      status: "Cancelled",
      refund_status: "unknown",
      refund_error: "Insufficient funds in the connected account to reverse this transfer.",
    });
    expect(notifier.cancelledByHost).toHaveBeenCalledWith(expect.anything(), { paid: true, refunded: false });
  });

  test("does not call a partial refund that Stripe already had a full one", async () => {
    const store = bookingStore(storedBooking());
    const partial = jest.fn(async (booking, amountCents) => ({
      ...refunded(booking, amountCents),
      stripeRefundId: "re_manual",
      refundedAmount: 50000,
    }));
    const { service, notifier } = serviceFor(store, { refund: partial });

    const answer = await service.cancel("booking-1", "token");

    expect(answer.refund).toEqual({ status: "unknown", amountCents: 245000 });
    expect(notifier.cancelledByHost).toHaveBeenCalledWith(expect.anything(), { paid: true, refunded: false });
  });

  test("answers with the refund and leaves the owed refund on the booking when saving it fails", async () => {
    const store = bookingStore(storedBooking());
    store.repository.recordGuestRefund.mockRejectedValue(new Error("write failed"));
    const { service } = serviceFor(store);

    const answer = await service.cancel("booking-1", "token");

    expect(answer.refund).toEqual({ status: "refunded", amountCents: 245000 });
    expect(store.row).toMatchObject({ status: "Cancelled", refund_status: "unknown", refund_requested_amount: 245000 });
    expect(console.error).toHaveBeenCalledWith(
      "Website booking: the refund of a host cancellation could not be saved.",
      expect.objectContaining({ bookingId: "booking-1", stripeRefundId: "re_1" })
    );
  });

  test("refunds nothing when the cancellation itself can not be saved", async () => {
    const store = bookingStore(storedBooking());
    store.repository.cancelSiteBookingByHost.mockRejectedValue(new Error("write failed"));
    const { service, refund } = serviceFor(store);

    await expect(service.cancel("booking-1", "token")).rejects.toThrow("write failed");
    expect(refund).not.toHaveBeenCalled();
  });
});

describe("a host cancels a website booking that waits for payment", () => {
  const awaiting = () => storedBooking({ status: "Awaiting Payment", paymentid: "cs_test_1" });

  test("closes the payment link first, then cancels without a refund", async () => {
    const store = bookingStore(awaiting());
    const checkout = checkoutWith("open");
    const { service, notifier, refund } = serviceFor(store, { checkout });

    const answer = await service.cancel("booking-1", "token");

    expect(answer).toEqual({ bookingId: "booking-1", status: "Cancelled", refund: null });
    expect(checkout.session.status).toBe("expired");
    expect(checkout.expireSession.mock.invocationCallOrder[0]).toBeLessThan(
      store.repository.cancelSiteBookingByHost.mock.invocationCallOrder[0]
    );
    expect(refund).not.toHaveBeenCalled();
    expect(store.row).toMatchObject({ status: "Cancelled" });
    expect(store.row.refund_status).toBeUndefined();
    expect(notifier.cancelledByHost).toHaveBeenCalledWith(expect.anything(), { paid: false, refunded: false });
  });

  test("does not cancel when the guest has just paid", async () => {
    const store = bookingStore(awaiting());
    const { service, notifier } = serviceFor(store, { checkout: checkoutWith("complete") });

    await expect(service.cancel("booking-1", "token")).rejects.toMatchObject({
      statusCode: 409,
      message: GUEST_JUST_PAID_MESSAGE,
    });
    expect(store.row.status).toBe("Awaiting Payment");
    expect(notifier.cancelledByHost).not.toHaveBeenCalled();
  });

  test("does not cancel when the reconcile run marked the booking Paid in between", async () => {
    const store = bookingStore(awaiting());
    const checkout = checkoutWith("open");
    checkout.expireSession.mockImplementation(async () => {
      Object.assign(store.row, { status: "Paid", paymentid: "pi_1" });
      return { ...checkout.session, status: "expired" };
    });
    const { service, refund } = serviceFor(store, { checkout });

    await expect(service.cancel("booking-1", "token")).rejects.toMatchObject({
      statusCode: 409,
      message: GUEST_JUST_PAID_MESSAGE,
    });
    expect(store.row.status).toBe("Paid");
    expect(refund).not.toHaveBeenCalled();
  });

  test("changes nothing when Stripe can not close the payment link", async () => {
    const store = bookingStore(awaiting());
    const checkout = checkoutWith("open");
    checkout.expireSession.mockRejectedValue(new Error("Stripe is down"));
    const { service } = serviceFor(store, { checkout });

    await expect(service.cancel("booking-1", "token")).rejects.toMatchObject({ statusCode: 502 });
    expect(store.row.status).toBe("Awaiting Payment");
  });
});

describe("what a host can not cancel here", () => {
  test.each([
    ["another host's booking", { userId: "host-2" }, {}, 403, "Only the host of this booking may cancel it."],
    [
      "a marketplace booking",
      {},
      { booking_source: null },
      400,
      "Only a booking from your website can be cancelled here.",
    ],
    ["a request", {}, { status: "Inquiry" }, 400, "This is still a request. Decline it instead."],
    ["a cancelled booking", {}, { status: "Cancelled" }, 409, "This booking is already cancelled."],
    [
      "a paid booking without a stored amount",
      {},
      { total_price_minor: null },
      409,
      "This booking has no stored amount to refund. Contact Domits support to cancel it.",
    ],
    [
      "a booking that waits for a payment that is not a website payment link",
      {},
      { status: "Awaiting Payment", paymentid: "pi_1" },
      409,
      "This booking waits for a payment that is not a website payment link. Contact Domits support to cancel it.",
    ],
  ])("%s", async (_case, options, booking, statusCode, message) => {
    const store = bookingStore(storedBooking(booking));
    const { service, refund } = serviceFor(store, options);

    await expect(service.cancel("booking-1", "token")).rejects.toMatchObject({ statusCode, message });
    expect(store.repository.cancelSiteBookingByHost).not.toHaveBeenCalled();
    expect(refund).not.toHaveBeenCalled();
  });
});
