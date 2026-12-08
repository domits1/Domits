const ReservationController = require("../../functions/General-Bookings-CRUD-Bookings-develop/controller/reservationController.js").default;

describe("Direct Booking destination-charge refunds", () => {
  const buildController = () => {
    const stripe = {
      paymentIntents: {
        retrieve: jest.fn().mockResolvedValue({ id: "pi_refund", status: "succeeded", currency: "eur" }),
      },
      refunds: {
        create: jest.fn().mockResolvedValue({ id: "re_refund", amount: 5000, currency: "eur", status: "succeeded" }),
      },
    };
    const controller = new ReservationController({
      bookingService: { getStripeClient: jest.fn().mockResolvedValue(stripe) },
      paymentService: {},
    });
    controller.getStripeInstance = jest.fn().mockResolvedValue(stripe);
    return { controller, stripe };
  };

  test("reverses the connected-account transfer and application fee for Direct Booking Website refunds", async () => {
    const { controller, stripe } = buildController();

    await controller.createStripeRefund("pi_refund", 5000, { reverseTransfer: true });

    expect(stripe.refunds.create).toHaveBeenCalledWith(
      {
        payment_intent: "pi_refund",
        amount: 5000,
        reason: "requested_by_customer",
        reverse_transfer: true,
        refund_application_fee: true,
      },
      { idempotencyKey: "refund-pi_refund-5000" }
    );
  });

  test("leaves marketplace refund parameters unchanged", async () => {
    const { controller, stripe } = buildController();

    await controller.createStripeRefund("pi_refund", 5000);

    expect(stripe.refunds.create).toHaveBeenCalledWith(
      {
        payment_intent: "pi_refund",
        amount: 5000,
        reason: "requested_by_customer",
      },
      { idempotencyKey: "refund-pi_refund-5000" }
    );
  });
});
