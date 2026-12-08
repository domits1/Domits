import { randomUUID } from "node:crypto";
import StripeRepository from "../data/stripeRepository.js";
import NotFoundException from "../util/exception/NotFoundException.js";
import ConflictException from "../util/exception/ConflictException.js";

const isReadablePaymentId = (paymentId) =>
  typeof paymentId === "string" && paymentId.trim() && !paymentId.trim().startsWith("FAILED");

class PaymentService {
  constructor({ stripeRepository = new StripeRepository() } = {}) {
    this.stripeRepository = stripeRepository;
  }

  async create(hostId, bookingId, propertyId, dates, { existingPaymentId = null, commission = null } = {}) {
    if (!hostId || !bookingId || !propertyId || !dates) {
      throw new NotFoundException("Missing required parameters: hostId, bookingId, propertyId, or dates.");
    }

    const hasExistingPayment = isReadablePaymentId(existingPaymentId);
    if (hasExistingPayment) {
      const existingIntent = await this.stripeRepository.getPaymentIntentByPaymentId(existingPaymentId);
      if (!existingIntent?.client_secret) {
        throw new Error("The existing payment could not be recovered.");
      }

      const expectedAmount = await this.stripeRepository.getPaymentIntentAmount(propertyId, dates, bookingId);
      if (!Number.isSafeInteger(expectedAmount) || expectedAmount < 0) {
        throw new Error("The current booking amount could not be verified.");
      }

      const commissionMatches =
        !commission || existingIntent.application_fee_amount === commission.commissionAmountCents;

      if (existingIntent.amount === expectedAmount && commissionMatches && existingIntent.status !== "canceled") {
        const paymentIntentId = existingIntent.id || existingPaymentId;
        const paymentIdClaimed = await this.stripeRepository.updatePaymentId(
          bookingId,
          paymentIntentId,
          null,
          { expectedPaymentId: existingPaymentId, commission }
        );
        if (!paymentIdClaimed) {
          throw new ConflictException("The existing payment is no longer assigned to this booking. Refresh and retry the payment.");
        }

        const paymentData = {
          stripePaymentId: paymentIntentId,
          stripeClientSecret: existingIntent.client_secret,
        };
        await this.stripeRepository.addPaymentToTable(paymentData);
        return {
          stripeClientSecret: paymentData.stripeClientSecret,
          stripePaymentId: paymentData.stripePaymentId,
          bookingId,
        };
      }

      const cancellableStatuses = new Set([
        "requires_payment_method",
        "requires_confirmation",
        "requires_action",
        "requires_capture",
      ]);
      if (existingIntent.status !== "canceled") {
        if (!cancellableStatuses.has(existingIntent.status)) {
          throw new Error("The existing payment has progressed and cannot be replaced safely.");
        }
        await this.stripeRepository.cancelPaymentIntent(existingIntent.id || existingPaymentId);
      }
    }

    const accountId = await this.stripeRepository.getStripeAccountId(hostId);
    const attemptId = randomUUID();
    const paymentData = await this.stripeRepository.createPaymentIntent(
      accountId,
      propertyId,
      dates,
      bookingId,
      { hostId, commission, attemptId }
    );

    const totalCents = paymentData?.breakdown?.customerPays ?? null;
    let paymentIdClaimed = null;
    try {
      paymentIdClaimed = await this.stripeRepository.updatePaymentId(
        bookingId,
        paymentData.stripePaymentId,
        totalCents,
        {
          expectedPaymentId: hasExistingPayment ? existingPaymentId : null,
          commission: paymentData.commission || commission,
        }
      );
      if (!paymentIdClaimed) {
        throw new ConflictException("Another payment attempt already owns this booking. Refresh and retry the payment.");
      }

      await this.stripeRepository.addPaymentToTable(paymentData);
    } catch (error) {
      if (paymentData?.stripePaymentId && paymentIdClaimed !== true) {
        try {
          await this.stripeRepository.cancelPaymentIntent(paymentData.stripePaymentId);
        } catch (cleanupError) {
          console.error("Failed to cancel a competing Stripe payment intent:", cleanupError);
        }
      }
      throw error;
    }

    return {
      stripeClientSecret: paymentData.stripeClientSecret,
      stripePaymentId: paymentData.stripePaymentId,
      bookingId,
    };
  }
  async cancel(paymentId, bookingId) {
    if (!paymentId || !bookingId) {
      throw new NotFoundException("Missing paymentId or bookingId for payment cleanup.");
    }

    await this.stripeRepository.cancelPaymentIntent(paymentId);
    await this.stripeRepository.clearPaymentId(bookingId, paymentId);
  }
}

export default PaymentService;
