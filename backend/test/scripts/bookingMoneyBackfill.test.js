jest.mock("../../scripts/lib/backfillCli.js", () => ({
  __esModule: true,
  updateBookingMinorUnits: jest.fn(),
}));

import { updateBookingMinorUnits } from "../../scripts/lib/backfillCli.js";
import {
  backfillDirectBookingFromPaymentIntent,
  backfillStoredBookingAmount,
  reconcileBookingRefund,
  resolveSourceCurrency,
} from "../../scripts/lib/bookingMoneyBackfill.js";

describe("Owner Statements booking money backfill", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "info").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("does not infer EUR for a Channex booking with no stored currency", () => {
    expect(resolveSourceCurrency({ bookingtype: "channex", currency: null, total_price: 120 })).toBeNull();
  });

  test("skips a Channex amount when its source currency is missing", async () => {
    const result = await backfillStoredBookingAmount(
      { id: "booking-1", bookingtype: "channex", currency: null, total_price: 120 },
      {},
      true
    );

    expect(result).toBe("skipped");
    expect(updateBookingMinorUnits).not.toHaveBeenCalled();
    expect(console.info).toHaveBeenCalledWith(
      "Skipping booking booking-1: Channex booking has no stored currency; the amount cannot be interpreted safely."
    );
  });

  test("reports eligible stored amounts as wouldUpdate during a dry run", async () => {
    const result = await backfillStoredBookingAmount(
      { id: "booking-2", bookingtype: "channex", currency: "JPY", total_price: "120" },
      {},
      false
    );

    expect(result).toBe("wouldUpdate");
    expect(updateBookingMinorUnits).not.toHaveBeenCalled();
    expect(console.info).toHaveBeenCalledWith("Booking booking-2: 120 JPY -> total_price_minor=120");
  });

  test("writes stored amounts only with --commit", async () => {
    updateBookingMinorUnits.mockResolvedValue("updated");
    const booking = { id: "booking-3", bookingtype: "channex", currency: "EUR", total_price: "12.50" };

    const result = await backfillStoredBookingAmount(booking, { db: true }, true);

    expect(result).toBe("updated");
    expect(updateBookingMinorUnits).toHaveBeenCalledWith(
      { db: true },
      booking,
      { total_price_minor: "1250" }
    );
  });

  test("reports a valid direct EUR PaymentIntent as wouldUpdate in dry-run mode", async () => {
    const stripe = {
      paymentIntents: {
        retrieve: jest.fn().mockResolvedValue({
          id: "pi_123",
          currency: "eur",
          status: "succeeded",
          amount: 12500,
          amount_received: 12500,
        }),
      },
    };
    const booking = {
      id: "booking-4",
      bookingtype: "direct",
      paymentid: "pi_123",
      currency: "EUR",
      total_price: "125.00",
    };

    const result = await backfillDirectBookingFromPaymentIntent(booking, stripe, {}, false);

    expect(result).toBe("wouldUpdate");
    expect(stripe.paymentIntents.retrieve).toHaveBeenCalledWith("pi_123");
    expect(updateBookingMinorUnits).not.toHaveBeenCalled();
  });

  test("skips a direct booking whose stored amount differs from Stripe", async () => {
    const stripe = {
      paymentIntents: {
        retrieve: jest.fn().mockResolvedValue({
          id: "pi_123",
          currency: "eur",
          status: "succeeded",
          amount: 12500,
          amount_received: 12500,
        }),
      },
    };
    const booking = {
      id: "booking-5",
      bookingtype: "direct",
      paymentid: "pi_123",
      currency: "EUR",
      total_price: "120.00",
    };

    const result = await backfillDirectBookingFromPaymentIntent(booking, stripe, {}, true);

    expect(result).toBe("skipped");
    expect(updateBookingMinorUnits).not.toHaveBeenCalled();
  });

  test("does not reconcile a refund linked to a different PaymentIntent", async () => {
    const stripe = {
      refunds: {
        retrieve: jest.fn().mockResolvedValue({
          id: "re_123",
          payment_intent: "pi_other",
          currency: "eur",
          status: "succeeded",
          amount: 2500,
        }),
      },
    };
    const client = { createQueryBuilder: jest.fn() };
    const booking = {
      id: "booking-6",
      paymentid: "pi_expected",
      stripe_refund_id: "re_123",
      currency: "EUR",
    };

    const result = await reconcileBookingRefund(booking, stripe, client, true);

    expect(result).toBe("skipped");
    expect(client.createQueryBuilder).not.toHaveBeenCalled();
  });

  test("skips a pending refund without changing stored refund fields", async () => {
    const stripe = {
      refunds: {
        retrieve: jest.fn().mockResolvedValue({
          id: "re_123",
          payment_intent: "pi_expected",
          currency: "eur",
          status: "pending",
          amount: 2500,
        }),
      },
    };
    const client = { createQueryBuilder: jest.fn() };
    const booking = {
      id: "booking-7",
      paymentid: "pi_expected",
      stripe_refund_id: "re_123",
      currency: "EUR",
    };

    const result = await reconcileBookingRefund(booking, stripe, client, true);

    expect(result).toBe("skipped");
    expect(client.createQueryBuilder).not.toHaveBeenCalled();
  });

  test("reconciles only when the refund and booking PaymentIntent IDs match", async () => {
    const execute = jest.fn().mockResolvedValue({ affected: 1 });
    const query = {
      update: jest.fn(() => query),
      set: jest.fn(() => query),
      where: jest.fn(() => query),
      andWhere: jest.fn(() => query),
      execute,
    };
    const client = { createQueryBuilder: jest.fn(() => query) };
    const stripe = {
      refunds: {
        retrieve: jest.fn().mockResolvedValue({
          id: "re_123",
          payment_intent: { id: "pi_expected" },
          currency: "eur",
          status: "succeeded",
          amount: 2500,
        }),
      },
    };
    const booking = {
      id: "booking-8",
      paymentid: "pi_expected",
      stripe_refund_id: "re_123",
      currency: "EUR",
    };

    const result = await reconcileBookingRefund(booking, stripe, client, true);

    expect(result).toBe("verified");
    expect(query.update).toHaveBeenCalled();
    expect(query.set).toHaveBeenCalledWith({ refund_status: "refunded", refunded_amount: 2500 });
    expect(query.andWhere).toHaveBeenCalledWith("stripe_refund_id = :refundId", { refundId: "re_123" });
    expect(query.andWhere).toHaveBeenCalledWith("paymentid = :paymentId", { paymentId: "pi_expected" });
  });

  test("treats a zero-row refund update as skipped", async () => {
    const execute = jest.fn().mockResolvedValue({ affected: 0 });
    const query = {
      update: jest.fn(() => query),
      set: jest.fn(() => query),
      where: jest.fn(() => query),
      andWhere: jest.fn(() => query),
      execute,
    };
    const client = { createQueryBuilder: jest.fn(() => query) };
    const stripe = {
      refunds: {
        retrieve: jest.fn().mockResolvedValue({
          id: "re_123",
          payment_intent: "pi_expected",
          currency: "eur",
          status: "failed",
          amount: 2500,
        }),
      },
    };
    const booking = {
      id: "booking-9",
      paymentid: "pi_expected",
      stripe_refund_id: "re_123",
      currency: "EUR",
    };

    const result = await reconcileBookingRefund(booking, stripe, client, true);

    expect(result).toBe("skipped");
  });
});
