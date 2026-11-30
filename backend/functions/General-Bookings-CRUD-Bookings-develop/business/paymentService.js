import StripeRepository from "../data/stripeRepository.js";
import NotFoundException from "../util/exception/NotFoundException.js";

const isReadablePaymentId = (paymentId) =>
  typeof paymentId === "string" && paymentId.trim() && !paymentId.trim().startsWith("FAILED");

class PaymentService {
  constructor({ stripeRepository = new StripeRepository() } = {}) {
    this.stripeRepository = stripeRepository;
  }

  async create(hostId, bookingId, propertyId, dates, existingPaymentId = null) {
    if (!hostId || !bookingId || !propertyId || !dates) {
      throw new NotFoundException("Missing required parameters: hostId, bookingId, propertyId, or dates.");
    }

    if (isReadablePaymentId(existingPaymentId)) {
      const existingIntent = await this.stripeRepository.getPaymentIntentByPaymentId(existingPaymentId);
      if (!existingIntent?.client_secret) {
        throw new Error("The existing payment could not be recovered.");
      }

      const expectedAmount = await this.stripeRepository.getPaymentIntentAmount(propertyId, dates);
      if (!Number.isSafeInteger(expectedAmount) || expectedAmount < 0) {
        throw new Error("The current booking amount could not be verified.");
      }

      if (existingIntent.amount === expectedAmount) {
        const paymentData = {
          stripePaymentId: existingIntent.id || existingPaymentId,
          stripeClientSecret: existingIntent.client_secret,
        };
        await this.stripeRepository.addPaymentToTable(paymentData);
        return {
          stripeClientSecret: paymentData.stripeClientSecret,
          bookingId,
        };
      }

      const existingPaymentIntentId = existingIntent.id || existingPaymentId;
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
        await this.stripeRepository.cancelPaymentIntent(existingPaymentIntentId);
      }
    }

    const accountId = await this.stripeRepository.getStripeAccountId(hostId);
    const paymentData = await this.stripeRepository.createPaymentIntent(accountId, propertyId, dates, bookingId);

    await this.stripeRepository.addPaymentToTable(paymentData);

    const totalCents = paymentData?.breakdown?.customerPays ?? null;
    await this.stripeRepository.updatePaymentId(bookingId, paymentData.stripePaymentId, totalCents);

    return {
      stripeClientSecret: paymentData.stripeClientSecret,
      bookingId,
    };
  }
}

export default PaymentService;
