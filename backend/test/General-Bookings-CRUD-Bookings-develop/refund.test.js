import {
  calculateRefundAmountCents,
  getRefundPercentage,
} from "../../functions/General-Bookings-CRUD-Bookings-develop/util/refundCalculator.js";
import ReservationController from "../../functions/General-Bookings-CRUD-Bookings-develop/controller/reservationController.js";
import PaymentService from "../../functions/General-Bookings-CRUD-Bookings-develop/business/paymentService.js";

describe("Refund Logic - 10 Test Scenarios", () => {
  const totalPrice = 10000; // €100.00
  const totalPriceCents = totalPrice * 100; // 10,000 cents

  // Test data for all refund policy windows
  const scenarios = [
    {
      name: "Flexible: Cancel 12h before (within 24h window)",
      policy: "flexible",
      hoursBeforeArrival: 12,
      expectedPercentage: 0,
      expectedAmountCents: 0,
    },
    {
      name: "Flexible: Cancel 25h before (outside 24h window)",
      policy: "flexible",
      hoursBeforeArrival: 25,
      expectedPercentage: 1,
      expectedAmountCents: totalPriceCents,
    },
    {
      name: "Moderate: Cancel 3 days before (less than 5 days)",
      policy: "moderate",
      hoursBeforeArrival: 72,
      expectedPercentage: 0.5,
      expectedAmountCents: Math.round(totalPriceCents * 0.5),
    },
    {
      name: "Moderate: Cancel 6 days before (5+ days)",
      policy: "moderate",
      hoursBeforeArrival: 144,
      expectedPercentage: 1,
      expectedAmountCents: totalPriceCents,
    },
    {
      name: "Limited: Cancel 6 days before (less than 7 days)",
      policy: "limited",
      hoursBeforeArrival: 144,
      expectedPercentage: 0,
      expectedAmountCents: 0,
    },
    {
      name: "Limited: Cancel 10 days before (7-14 days)",
      policy: "limited",
      hoursBeforeArrival: 240,
      expectedPercentage: 0.5,
      expectedAmountCents: Math.round(totalPriceCents * 0.5),
    },
    {
      name: "Limited: Cancel 15 days before (14+ days)",
      policy: "limited",
      hoursBeforeArrival: 360,
      expectedPercentage: 1,
      expectedAmountCents: totalPriceCents,
    },
    {
      name: "Firm: Cancel 6 days before (less than 7 days)",
      policy: "firm",
      hoursBeforeArrival: 144,
      expectedPercentage: 0,
      expectedAmountCents: 0,
    },
    {
      name: "Firm: Cancel 25 days before (7-30 days)",
      policy: "firm",
      hoursBeforeArrival: 600,
      expectedPercentage: 0.5,
      expectedAmountCents: Math.round(totalPriceCents * 0.5),
    },
    {
      name: "Firm: Cancel 35 days before (30+ days)",
      policy: "firm",
      hoursBeforeArrival: 840,
      expectedPercentage: 1,
      expectedAmountCents: totalPriceCents,
    },
    {
      name: "Semi-strict: Cancel 61 days before (60+ days)",
      policy: "semi-strict",
      hoursBeforeArrival: 1464,
      expectedPercentage: 1,
      expectedAmountCents: totalPriceCents,
    },
    {
      name: "Semi-strict: Cancel 59 days before (less than 60 days)",
      policy: "semi-strict",
      hoursBeforeArrival: 1416,
      expectedPercentage: 0,
      expectedAmountCents: 0,
    },
    {
      name: "Strict: Cancel 91 days before (90+ days)",
      policy: "strict",
      hoursBeforeArrival: 2184,
      expectedPercentage: 1,
      expectedAmountCents: totalPriceCents,
    },
    {
      name: "Strict: Cancel 89 days before (less than 90 days)",
      policy: "strict",
      hoursBeforeArrival: 2136,
      expectedPercentage: 0,
      expectedAmountCents: 0,
    },
    {
      name: "Super-strict: Cancel 181 days before (180+ days)",
      policy: "super-strict",
      hoursBeforeArrival: 4344,
      expectedPercentage: 1,
      expectedAmountCents: totalPriceCents,
    },
    {
      name: "Super-strict: Cancel 179 days before (less than 180 days)",
      policy: "super-strict",
      hoursBeforeArrival: 4296,
      expectedPercentage: 0,
      expectedAmountCents: 0,
    },
    {
      name: "Non-refundable: Cancel 300 days before (no refund)",
      policy: "non-refundable",
      hoursBeforeArrival: 7200,
      expectedPercentage: 0,
      expectedAmountCents: 0,
    },
  ];

  describe("Refund Calculator - getRefundPercentage()", () => {
    scenarios.forEach((scenario) => {
      it(scenario.name, () => {
        const now = new Date();
        const arrivalDate = new Date(now.getTime() + scenario.hoursBeforeArrival * 60 * 60 * 1000);

        const percentage = getRefundPercentage(scenario.policy, arrivalDate, now);

        expect(percentage).toBe(scenario.expectedPercentage);
      });
    });

    it.each(["FakePolicy", null, undefined, ""])("should throw for unknown policy %p", (policy) => {
      const now = new Date();
      const futureDate = new Date(now.getTime() + 24 * 60 * 60 * 1000);

      expect(() => getRefundPercentage(policy, futureDate, now)).toThrow("Unsupported cancellation policy");
    });

    it("should throw error for invalid arrival date", () => {
      expect(() => {
        getRefundPercentage("flexible", "not-a-date", new Date());
      }).toThrow("Invalid arrivalDate");
    });
  });

  describe("Refund Calculator - calculateRefundAmountCents()", () => {
    scenarios.forEach((scenario) => {
      it(`${scenario.name} - calculates correct amount`, () => {
        const now = new Date();
        const arrivalDate = new Date(now.getTime() + scenario.hoursBeforeArrival * 60 * 60 * 1000);

        const amountCents = calculateRefundAmountCents(scenario.policy, arrivalDate, totalPriceCents, now);

        expect(amountCents).toBe(scenario.expectedAmountCents);
      });
    });

    it("should reject negative totalPriceCents", () => {
      const now = new Date();
      const futureDate = new Date(now.getTime() + 24 * 60 * 60 * 1000);

      expect(() => {
        calculateRefundAmountCents("flexible", futureDate, -100, now);
      }).toThrow("totalPriceCents must be a non-negative number");
    });

    it("should reject non-finite totalPriceCents", () => {
      const now = new Date();
      const futureDate = new Date(now.getTime() + 24 * 60 * 60 * 1000);

      expect(() => {
        calculateRefundAmountCents("flexible", futureDate, Number.NaN, now);
      }).toThrow("totalPriceCents must be a non-negative number");
    });
  });

  describe("Cancellation Flow with Mocked Stripe", () => {
    let controller;
    let mockBookingService;
    let mockStripe;
    const authEvent = { headers: { Authorization: "Bearer test_token" } };
    const bookingDefaults = {
      id: "booking123",
      guestid: "guest123",

      cancellation_policy: "flexible",
      total_price: 100,
      paymentid: "pi_test_123456",
      status: "Confirmed",
    };

    beforeEach(() => {
      mockStripe = {
        paymentIntents: {
          retrieve: jest.fn().mockResolvedValue({
            id: "pi_test_123456",
            currency: "eur",
            status: "succeeded",
          }),
        },
        refunds: {
          create: jest.fn().mockResolvedValue({
            id: "re_test_123456",
            amount: 5000,
            currency: "eur",
            status: "succeeded",
          }),
          retrieve: jest.fn().mockResolvedValue({
            id: "re_existing_123",
            amount: 10000,
            currency: "eur",
            status: "succeeded",
          }),
        },
      };

      mockBookingService = {
        authManager: {
          authenticateUser: jest.fn().mockResolvedValue({ sub: "guest123" }),
        },
        getStripeClient: jest.fn().mockResolvedValue(mockStripe),
        reservationRepository: {
          getBookingById: jest.fn(),
          cancelBookingByGuest: jest.fn().mockResolvedValue({
            response: { id: "booking123", status: "Cancelled" },
            statusCode: 200,
          }),
          recordGuestRefund: jest.fn().mockResolvedValue({
            response: { id: "booking123", status: "Cancelled" },
            statusCode: 200,
          }),
        },
        priceLabsBookingNotifier: {
          notifyBookingChange: jest.fn().mockResolvedValue({}),
        },
      };

      controller = new ReservationController({
        bookingService: mockBookingService,
        paymentService: new PaymentService(),
      });
      controller.stripe = mockStripe;
    });

    const arrivalDateHoursFromNow = (hours) => new Date(Date.now() + hours * 60 * 60 * 1000);

    const mockBooking = (overrides = {}) => {
      const booking = {
        ...bookingDefaults,
        arrivaldate: arrivalDateHoursFromNow(25),
        ...overrides,
      };
      mockBookingService.reservationRepository.getBookingById.mockResolvedValue({ response: booking });
      return booking;
    };

    // The Channex outbox change passed to the cancel is covered in bookingService.channex.test.js.
    const expectCancelRecord = (bookingId, refundInfo) => {
      const { cancelBookingByGuest, recordGuestRefund } = mockBookingService.reservationRepository;
      expect(cancelBookingByGuest).toHaveBeenCalledWith(bookingId, "guest123", expect.any(Array));
      expect(recordGuestRefund).toHaveBeenCalledWith(bookingId, refundInfo);
    };

    const expectRefundRecord = (bookingId, overrides = {}) => {
      expectCancelRecord(bookingId, {
        requestedAmount: Math.round(bookingDefaults.total_price * 100),
        refundedAmount: 0,
        stripeRefundId: null,
        refundError: null,
        refundStatus: null,
        ...overrides,
      });
    };

    it("cancels the booking before any money moves", async () => {
      const bookingId = "booking_order";
      mockBooking({ id: bookingId, cancellation_policy: "flexible" });

      await controller.cancelBooking(bookingId, authEvent);

      const { cancelBookingByGuest, recordGuestRefund } = mockBookingService.reservationRepository;
      expect(cancelBookingByGuest.mock.invocationCallOrder[0]).toBeLessThan(
        mockStripe.refunds.create.mock.invocationCallOrder[0]
      );
      expect(mockStripe.refunds.create.mock.invocationCallOrder[0]).toBeLessThan(
        recordGuestRefund.mock.invocationCallOrder[0]
      );
    });

    it("refunds nothing when the cancellation fails", async () => {
      const bookingId = "booking_cancel_fails";
      mockBooking({ id: bookingId, cancellation_policy: "flexible" });
      mockBookingService.reservationRepository.cancelBookingByGuest.mockRejectedValue(new Error("conflict"));

      await expect(controller.cancelBooking(bookingId, authEvent)).rejects.toThrow("conflict");

      expect(mockStripe.refunds.create).not.toHaveBeenCalled();
      expect(mockBookingService.reservationRepository.recordGuestRefund).not.toHaveBeenCalled();
    });

    it("refuses to cancel or refund a closed stay the host checked out", async () => {
      const bookingId = "booking_closed";
      mockBooking({ id: bookingId, status: "Paid", checked_out_at: Date.now() });

      await expect(controller.cancelBooking(bookingId, authEvent)).rejects.toThrow(
        "This stay is closed and can no longer be changed."
      );

      expect(mockBookingService.reservationRepository.cancelBookingByGuest).not.toHaveBeenCalled();
      expect(mockStripe.refunds.create).not.toHaveBeenCalled();
      expect(mockBookingService.reservationRepository.recordGuestRefund).not.toHaveBeenCalled();
    });

    it("should process refund successfully for Moderate policy 3 days before", async () => {
      const bookingId = "booking_moderate_3d";
      mockBooking({
        id: bookingId,
        cancellation_policy: "moderate",
        arrivaldate: arrivalDateHoursFromNow(72),
      });

      const result = await controller.cancelBooking(bookingId, authEvent);

      expect(mockStripe.paymentIntents.retrieve).toHaveBeenCalledWith("pi_test_123456");

      expect(mockStripe.refunds.create).toHaveBeenCalledWith(
        {
          payment_intent: "pi_test_123456",
          amount: 5000,
          reason: "requested_by_customer",
        },
        {
          idempotencyKey: "refund-pi_test_123456-5000",
        }
      );

      expectRefundRecord(bookingId, {
        requestedAmount: 5000,
        refundedAmount: 5000,
        stripeRefundId: "re_test_123456",
        refundStatus: "refunded",
      });

      expect(result.statusCode).toBe(200);
    });

    it("should not create a second Stripe refund when the booking already has a refund id", async () => {
      const bookingId = "booking_already_refunded";
      mockBooking({
        id: bookingId,
        paymentid: "pi_test_already_refunded",
        stripe_refund_id: "re_existing_123",
        refunded_amount: 10000,
        status: "Cancelled",
      });

      const result = await controller.cancelBooking(bookingId, authEvent);

      expect(mockStripe.paymentIntents.retrieve).not.toHaveBeenCalled();
      expect(mockStripe.refunds.retrieve).toHaveBeenCalledWith("re_existing_123");
      expect(mockStripe.refunds.create).not.toHaveBeenCalled();
      expectRefundRecord(bookingId, {
        requestedAmount: 10000,
        refundedAmount: 10000,
        stripeRefundId: "re_existing_123",
        refundStatus: "refunded",
      });
      expect(result.statusCode).toBe(200);
    });

    it("preserves a previously confirmed refund when Stripe cannot be queried again", async () => {
      const bookingId = "booking_refund_already_confirmed";
      mockBooking({
        id: bookingId,
        paymentid: "pi_test_already_refunded",
        stripe_refund_id: "re_existing_123",
        refunded_amount: 10000,
        refund_status: "refunded",
        status: "Cancelled",
      });
      mockBookingService.getStripeClient.mockResolvedValue(null);

      const result = await controller.cancelBooking(bookingId, authEvent);

      expect(mockStripe.refunds.retrieve).not.toHaveBeenCalled();
      expect(mockStripe.refunds.create).not.toHaveBeenCalled();
      expectRefundRecord(bookingId, {
        requestedAmount: 10000,
        refundedAmount: 10000,
        stripeRefundId: "re_existing_123",
        refundStatus: "refunded",
      });
      expect(result.statusCode).toBe(200);
    });

    it("should not refund a non-EUR PaymentIntent", async () => {
      const bookingId = "booking_usd_payment";
      mockBooking({ id: bookingId, paymentid: "pi_test_usd" });
      mockStripe.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_test_usd",
        currency: "usd",
        status: "succeeded",
      });

      const result = await controller.cancelBooking(bookingId, authEvent);

      expect(mockStripe.refunds.create).not.toHaveBeenCalled();
      expectRefundRecord(bookingId, {
        refundedAmount: undefined,
        refundError: "Cannot refund usd PaymentIntent pi_test_usd; expected eur.",
        refundStatus: "unknown",
      });
      expect(result.statusCode).toBe(200);
    });

    it("should not process refund for Flexible policy within 24h", async () => {
      const bookingId = "booking_flexible_12h";
      mockBooking({
        id: bookingId,
        status: "Paid",
        arrivaldate: arrivalDateHoursFromNow(12),
        paymentid: "pi_test_789012",
      });

      const result = await controller.cancelBooking(bookingId, authEvent);

      expect(mockStripe.refunds.create).not.toHaveBeenCalled();
      expectRefundRecord(bookingId, {
        requestedAmount: 0,
        refundedAmount: 0,
        refundStatus: "not_refunded",
      });

      expect(result.statusCode).toBe(200);
    });

    it("records a refund error and refunds nothing when the booking has no known policy", async () => {
      const bookingId = "booking_without_policy";
      mockBooking({ id: bookingId, cancellation_policy: null });

      const result = await controller.cancelBooking(bookingId, authEvent);

      expect(mockStripe.refunds.create).not.toHaveBeenCalled();
      expectCancelRecord(bookingId, {
        stripeRefundId: null,
        refundError: "Unsupported cancellation policy: null",
        refundStatus: "unknown",
      });
      expect(result.statusCode).toBe(200);
    });

    it("should handle Stripe API errors gracefully and still cancel booking", async () => {
      const bookingId = "booking_stripe_error";
      mockBooking({ id: bookingId, paymentid: "pi_test_failed" });
      mockStripe.refunds.create.mockRejectedValue(new Error("Card declined"));

      const result = await controller.cancelBooking(bookingId, authEvent);

      expectRefundRecord(bookingId, {
        refundedAmount: undefined,
        refundError: "Card declined",
        refundStatus: "unknown",
      });

      expect(result.statusCode).toBe(200);
    });

    it("should handle missing Stripe configuration", async () => {
      const bookingId = "booking_no_stripe";
      mockBooking({ id: bookingId, paymentid: "pi_test_123" });
      mockBookingService.getStripeClient.mockResolvedValue(null);
      controller.stripe = null;

      const result = await controller.cancelBooking(bookingId, authEvent);

      expect(mockStripe.refunds.create).not.toHaveBeenCalled();
      expectRefundRecord(bookingId, { refundedAmount: undefined, refundStatus: "unknown" });

      expect(result.statusCode).toBe(200);
    });

    it.each([
      { bookingId: "booking_no_payment", status: "Confirmed", refundStatus: null, refundedAmount: undefined },
      { bookingId: "booking_paid_without_payment_id", status: "Paid", refundStatus: "unknown", refundedAmount: undefined },
    ])("handles a booking without a Stripe PaymentIntent: $bookingId", async ({ bookingId, status, refundStatus, refundedAmount }) => {
      mockBooking({ id: bookingId, status, paymentid: null });

      const result = await controller.cancelBooking(bookingId, authEvent);

      expect(mockStripe.refunds.create).not.toHaveBeenCalled();
      expectRefundRecord(bookingId, { refundStatus, refundedAmount });
      expect(result.statusCode).toBe(200);
    });

    it.each([
      { stripeStatus: "requires_payment_method", refundStatus: "not_refunded", refundedAmount: 0 },
      { stripeStatus: "requires_action", refundStatus: "not_refunded", refundedAmount: 0 },
      { stripeStatus: "canceled", refundStatus: "not_refunded", refundedAmount: 0 },
      { stripeStatus: "processing", refundStatus: "unknown", refundedAmount: undefined },
    ])("does not create a refund for an unpaid $stripeStatus PaymentIntent", async ({ stripeStatus, refundStatus, refundedAmount }) => {
      const bookingId = `booking_unpaid_${stripeStatus}`;
      mockBooking({ id: bookingId, status: "Awaiting Payment", paymentid: `pi_${stripeStatus}` });
      mockStripe.paymentIntents.retrieve.mockResolvedValue({
        id: `pi_${stripeStatus}`,
        currency: "eur",
        status: stripeStatus,
      });

      const result = await controller.cancelBooking(bookingId, authEvent);

      expect(mockStripe.paymentIntents.retrieve).toHaveBeenCalledWith(`pi_${stripeStatus}`);
      expect(mockStripe.refunds.create).not.toHaveBeenCalled();
      expectRefundRecord(bookingId, { refundStatus, refundedAmount });
      expect(result.statusCode).toBe(200);
    });

    it.each([
      { stripeStatus: "pending", refundStatus: "unknown", refundedAmount: undefined },
      { stripeStatus: "failed", refundStatus: "not_refunded", refundedAmount: 0 },
    ])("maps a Stripe $stripeStatus refund to the expected state", async ({ stripeStatus, refundStatus, refundedAmount }) => {
      const bookingId = `booking_refund_${stripeStatus}`;
      const stripeRefundId = `re_${stripeStatus}`;
      mockBooking({ id: bookingId, paymentid: `pi_${stripeStatus}` });
      mockStripe.refunds.create.mockResolvedValue({
        id: stripeRefundId,
        amount: 10000,
        status: stripeStatus,
      });

      await controller.cancelBooking(bookingId, authEvent);

      expectRefundRecord(bookingId, { stripeRefundId, refundStatus, refundedAmount });
    });

    it("does not send Channex synthetic payment references to Stripe", async () => {
      const bookingId = "booking_channex_reference";
      mockBooking({ id: bookingId, paymentid: "CHANNEX:external-reservation", status: "Paid" });

      await controller.cancelBooking(bookingId, authEvent);

      expect(mockStripe.paymentIntents.retrieve).not.toHaveBeenCalled();
      expect(mockStripe.refunds.create).not.toHaveBeenCalled();
      expectRefundRecord(bookingId, {
        refundedAmount: undefined,
        refundStatus: "unknown",
      });
    });

    it("should correctly round refund amounts in cents", async () => {
      const bookingId = "booking_rounding";
      const priceInEuros = 33.33;
      const priceInCents = Math.round(priceInEuros * 100);
      mockBooking({
        id: bookingId,
        cancellation_policy: "moderate",
        arrivaldate: arrivalDateHoursFromNow(72),
        total_price: priceInEuros,
        paymentid: "pi_test_odd",
      });

      await controller.cancelBooking(bookingId, authEvent);

      const expectedRefund = Math.round(priceInCents * 0.5);
      expect(mockStripe.refunds.create).toHaveBeenCalledWith(
        {
          payment_intent: "pi_test_odd",
          amount: expectedRefund,
          reason: "requested_by_customer",
        },
        {
          idempotencyKey: `refund-pi_test_odd-${expectedRefund}`,
        }
      );
    });
  });

  describe("Edge Cases", () => {
    it("should handle zero-value booking", () => {
      const now = new Date();
      const futureDate = new Date(now.getTime() + 24 * 60 * 60 * 1000);

      const refund = calculateRefundAmountCents("flexible", futureDate, 0, now);
      expect(refund).toBe(0);
    });

    it("should handle very large booking amounts", () => {
      const now = new Date();
      const futureDate = new Date(now.getTime() + 150 * 60 * 60 * 1000);
      const largePriceCents = 99999999;

      const refund = calculateRefundAmountCents("moderate", futureDate, largePriceCents, now);
      expect(refund).toBe(largePriceCents);
      expect(refund).toBeLessThanOrEqual(largePriceCents);
    });

    it("should treat cancellation at exact policy threshold as meeting that threshold", () => {
      const now = new Date();
      const exactly5DaysLater = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000);

      const percentage = getRefundPercentage("moderate", exactly5DaysLater, now);
      expect(percentage).toBe(1);
    });

    it("should handle cancellation just before threshold", () => {
      const now = new Date();
      const just4DaysAnd59MinsLater = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000 - 60 * 1000);

      const percentage = getRefundPercentage("moderate", just4DaysAnd59MinsLater, now);
      expect(percentage).toBe(0.5);
    });
  });
});
