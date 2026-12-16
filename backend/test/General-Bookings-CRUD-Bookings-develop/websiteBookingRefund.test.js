import ReservationController from "../../functions/General-Bookings-CRUD-Bookings-develop/controller/reservationController.js";

const DAY = 24 * 60 * 60 * 1000;

const stripeWith = (paymentIntent, { failWith = null } = {}) => {
  const created = [];
  const byKey = new Map();
  const create = jest.fn(async (params, { idempotencyKey }) => {
    const earlier = byKey.get(idempotencyKey);
    if (earlier) {
      if (JSON.stringify(earlier.params) !== JSON.stringify(params)) {
        throw new Error(
          "Keys for idempotent requests can only be used with the same parameters they were first used with."
        );
      }
      return earlier.refund;
    }
    if (failWith) throw failWith;
    const refund = { id: `re_${created.length + 1}`, amount: params.amount, currency: "eur", status: "succeeded" };
    created.push({ params, idempotencyKey });
    byKey.set(idempotencyKey, { params, refund });
    return refund;
  });
  return {
    created,
    paymentIntents: { retrieve: jest.fn(async () => paymentIntent) },
    refunds: { create, retrieve: jest.fn() },
  };
};

const controllerWith = (stripe) => {
  const financeNotificationSender = jest.fn();
  const controller = new ReservationController({
    bookingService: { getStripeClient: jest.fn(async () => stripe) },
    paymentService: {},
    siteCheckoutReconcileService: {},
    financeNotificationSender,
  });
  return { controller, financeNotificationSender };
};

const websiteBooking = (overrides = {}) => ({
  id: "booking-site-1",
  guestid: "dbw-guest-1",
  hostid: "host-1",
  property_id: "property-1",
  booking_source: "STANDALONE_SITE",
  status: "Paid",
  paymentid: "pi_site_1",
  total_price_minor: 100000,
  cancellation_policy: "flexible",
  arrivaldate: Date.now() + 10 * DAY,
  ...overrides,
});

const destinationCharge = (overrides = {}) => ({
  id: "pi_site_1",
  status: "succeeded",
  currency: "eur",
  transfer_data: { destination: "acct_host_1" },
  metadata: { bookingId: "booking-site-1" },
  ...overrides,
});

describe("the refund of a website booking", () => {
  test("takes the money back from the host's transfer and returns the commission with it", async () => {
    const stripe = stripeWith(destinationCharge());
    const { controller } = controllerWith(stripe);

    const refund = await controller.processCancellationRefund(websiteBooking());

    expect(stripe.created.map(({ params }) => params)).toEqual([
      {
        payment_intent: "pi_site_1",
        amount: 100000,
        reason: "requested_by_customer",
        reverse_transfer: true,
        refund_application_fee: true,
      },
    ]);
    expect(refund).toMatchObject({ refundStatus: "refunded", refundedAmount: 100000, stripeRefundId: "re_1" });
  });

  test("a partial refund reverses the same share of the transfer and the commission", async () => {
    const stripe = stripeWith(destinationCharge());
    const { controller } = controllerWith(stripe);

    await controller.processCancellationRefund(
      websiteBooking({ cancellation_policy: "moderate", arrivaldate: Date.now() + 3 * DAY })
    );

    expect(stripe.created[0].params).toMatchObject({
      amount: 50000,
      reverse_transfer: true,
      refund_application_fee: true,
    });
  });

  test("leaves the refund of a marketplace booking as it was", async () => {
    const stripe = stripeWith(destinationCharge({ metadata: {} }));
    const { controller } = controllerWith(stripe);

    await controller.processCancellationRefund(websiteBooking({ booking_source: null }));

    expect(stripe.created).toEqual([
      {
        params: { payment_intent: "pi_site_1", amount: 100000, reason: "requested_by_customer" },
        idempotencyKey: "refund-pi_site_1-100000",
      },
    ]);
  });
});
